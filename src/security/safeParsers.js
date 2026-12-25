import { MumrError } from '../core/errors.js';

export const DEFAULT_MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const DEFAULT_MAX_ROWS = 5000;

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function assertSafeInputSize(rawText, { maxBytes = DEFAULT_MAX_FILE_BYTES } = {}) {
  const bytes = Buffer.byteLength(String(rawText ?? ''), 'utf8');
  if (bytes > maxBytes) {
    throw new MumrError(`Input exceeds maximum allowed size (${maxBytes} bytes).`, {
      code: 'INPUT_TOO_LARGE',
      status: 413,
    });
  }
}

export function assertSafeHttpsUrl(rawUrl, { allowLocalhostHttp = false } = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl ?? ''));
  } catch {
    throw new MumrError('Invalid URL.', { code: 'INVALID_URL', status: 400 });
  }
  if (parsed.username || parsed.password) {
    throw new MumrError('Credentials in URLs are not allowed.', {
      code: 'BLOCKED_URL_CREDENTIALS',
      status: 400,
    });
  }
  if (
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '::1' ||
    parsed.hostname === '[::1]' ||
    parsed.hostname.endsWith('.local') ||
    parsed.hostname.endsWith('.internal') ||
    /^127\./.test(parsed.hostname) ||
    /^10\./.test(parsed.hostname) ||
    /^192\.168\./.test(parsed.hostname) ||
    /^169\.254\./.test(parsed.hostname) ||
    /^172\.(?:1[6-9]|2\d|3[0-1])\./.test(parsed.hostname) ||
    /^0\./.test(parsed.hostname)
  ) {
    if (!allowLocalhostHttp) {
      throw new MumrError('Private, loopback, or link-local hosts are blocked.', {
        code: 'PRIVATE_HOST_BLOCKED',
        status: 400,
      });
    }
  }
  const isLocal =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '::1' ||
    parsed.hostname === '[::1]';
  if (parsed.protocol !== 'https:' && !(allowLocalhostHttp && parsed.protocol === 'http:' && isLocal)) {
    throw new MumrError('Only HTTPS URLs are permitted.', {
      code: 'INSECURE_URL_BLOCKED',
      status: 400,
    });
  }
  return parsed;
}

export function assertSameOriginApiUrl(nextUrlStr, apiBaseUrl, expectedPathPrefix = '') {
  const base = new URL(apiBaseUrl);
  const next = new URL(nextUrlStr, base);
  if (next.origin !== base.origin || next.username || next.password) {
    throw new MumrError('Refusing cross-origin pagination URL.', {
      code: 'CROSS_ORIGIN_PAGINATION_BLOCKED',
      status: 502,
    });
  }
  if (expectedPathPrefix && !next.pathname.startsWith(expectedPathPrefix)) {
    throw new MumrError('Pagination URL escaped expected API path prefix.', {
      code: 'INVALID_PAGINATION_PATH',
      status: 502,
    });
  }
  return next.toString();
}

export const DEFAULT_MAX_COLUMNS = 64;
export const DEFAULT_MAX_FIELD_CHARS = 8192;

function detectDelimiter(text) {
  const candidates = [',', ';', '\t', '|'];
  const counts = [0, 0, 0, 0];
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') i += 1;
      else inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && (ch === '\n' || ch === '\r')) break;
    if (!inQuotes) {
      const idx = candidates.indexOf(ch);
      if (idx >= 0) counts[idx] += 1;
    }
  }
  let best = 0;
  for (let i = 1; i < counts.length; i += 1) {
    if (counts[i] > counts[best]) best = i;
  }
  return candidates[best];
}

export function parseCsvBounded(
  rawInput,
  {
    maxBytes = DEFAULT_MAX_FILE_BYTES,
    maxRows = DEFAULT_MAX_ROWS,
    maxColumns = DEFAULT_MAX_COLUMNS,
    maxFieldChars = DEFAULT_MAX_FIELD_CHARS,
  } = {}
) {
  assertSafeInputSize(rawInput, { maxBytes });
  const text = stripBom(String(rawInput ?? ''));
  if (!text.trim()) return { headers: [], rows: [] };

  const delim = detectDelimiter(text);
  const records = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  const pushRecord = () => {
    row.push(field);
    field = '';
    if (row.length > maxColumns) {
      throw new MumrError(`CSV exceeds maximum column limit (${maxColumns}).`, {
        code: 'CSV_COLUMN_LIMIT_EXCEEDED',
        status: 413,
      });
    }
    if (row.some((c) => c.trim() !== '')) {
      if (records.length >= maxRows + 1) {
        throw new MumrError(`CSV exceeds maximum row limit (${maxRows}).`, {
          code: 'CSV_ROW_LIMIT_EXCEEDED',
          status: 413,
        });
      }
      records.push(row);
    }
    row = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      pushRecord();
      if (text[i + 1] === '\n') i += 1;
    } else if (ch === '\n') {
      pushRecord();
    } else {
      field += ch;
    }
    if (field.length > maxFieldChars) {
      throw new MumrError(`CSV field exceeds maximum length (${maxFieldChars} chars).`, {
        code: 'CSV_FIELD_TOO_LARGE',
        status: 413,
      });
    }
  }
  if (inQuotes) {
    throw new MumrError('Unterminated quoted field in CSV.', {
      code: 'MALFORMED_CSV',
      status: 400,
    });
  }
  if (field !== '' || row.length > 0) pushRecord();
  if (records.length === 0) return { headers: [], rows: [] };

  const headers = [];
  const seenHeaders = new Map();
  for (const rawH of records[0]) {
    const base = rawH.trim();
    const count = (seenHeaders.get(base) || 0) + 1;
    seenHeaders.set(base, count);
    headers.push(count === 1 ? base : `${base}_${count}`);
  }
  const rows = records.slice(1).map((cols) => {
    const obj = {};
    const limit = Math.min(headers.length, cols.length);
    for (let i = 0; i < limit; i += 1) {
      obj[headers[i]] = cols[i] !== undefined ? cols[i].trim() : '';
    }
    return obj;
  });
  return { headers, rows };
}

function unescapeXmlEntities(str) {
  return String(str ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

// Strict XXE-safe Apple Music / iTunes XML plist track extractor:
// allows only the standard external Apple plist DTD with zero internal subset or ENTITY declarations.
const SAFE_APPLE_DOCTYPE_RE =
  /^<!DOCTYPE\s+plist\s+PUBLIC\s+"-\/\/Apple(?: Computer)?\/\/DTD PLIST 1\.0\/\/EN"\s+"http:\/\/www\.apple\.com\/DTDs\/PropertyList-1\.0\.dtd"\s*>$/i;

export function parseAppleXmlPlistSafe(
  rawInput,
  { maxBytes = DEFAULT_MAX_FILE_BYTES, maxRows = DEFAULT_MAX_ROWS } = {}
) {
  assertSafeInputSize(rawInput, { maxBytes });
  const text = stripBom(String(rawInput ?? ''));
  if (/<!\s*ENTITY\b/i.test(text)) {
    throw new MumrError('XML ENTITY declarations are blocked for XXE safety.', {
      code: 'XML_XXE_BLOCKED',
      status: 400,
    });
  }
  const doctypeMatches = text.match(/<!\s*DOCTYPE\b[^>]*>/gi) || [];
  for (const dt of doctypeMatches) {
    if (dt.includes('[') || !SAFE_APPLE_DOCTYPE_RE.test(dt.trim())) {
      throw new MumrError('Custom XML DOCTYPE declarations are blocked for XXE safety.', {
        code: 'XML_XXE_BLOCKED',
        status: 400,
      });
    }
  }

  const tracks = [];
  const dictRe = /<key>\s*\d+\s*<\/key>\s*<dict>([\s\S]*?)<\/dict>/gi;
  const pairRe = /<key>([\s\S]*?)<\/key>\s*(?:<string>([\s\S]*?)<\/string>|<integer>(-?\d+)<\/integer>|<(true|false)\s*\/>)/gi;
  let match;

  while ((match = dictRe.exec(text)) !== null) {
    const body = match[1];
    const obj = {};
    let pair;
    pairRe.lastIndex = 0;
    while ((pair = pairRe.exec(body)) !== null) {
      const k = unescapeXmlEntities(pair[1]).trim();
      if (pair[2] !== undefined) obj[k] = unescapeXmlEntities(pair[2]);
      else if (pair[3] !== undefined) obj[k] = Number(pair[3]);
      else if (pair[4] !== undefined) obj[k] = pair[4] === 'true';
    }
    if (obj.Name) {
      tracks.push(obj);
      if (tracks.length > maxRows) {
        throw new MumrError(`XML playlist exceeds maximum row limit (${maxRows}).`, {
          code: 'XML_ROW_LIMIT_EXCEEDED',
          status: 413,
        });
      }
    }
  }
  return tracks;
}

// RFC 8216 Extended M3U / M3U8 parser (#EXTM3U / #EXTINF:<seconds>,<Artist - Title>).
export function parseM3u8Safe(rawInput, { maxBytes = DEFAULT_MAX_FILE_BYTES, maxRows = DEFAULT_MAX_ROWS } = {}) {
  assertSafeInputSize(rawInput, { maxBytes });
  const lines = stripBom(String(rawInput ?? ''))
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items = [];
  let pendingMeta = null;

  for (const line of lines) {
    if (line.startsWith('#EXT-X-TARGETDURATION') || line.startsWith('#EXTINF:') && line.endsWith(',')) {
      if (line.startsWith('#EXT-X-TARGETDURATION')) {
        throw new MumrError('HLS segment manifests are not track playlists.', {
          code: 'HLS_MANIFEST_UNSUPPORTED',
          status: 400,
        });
      }
    }
    if (line.startsWith('#EXTM3U')) continue;
    if (line.startsWith('#EXTINF:')) {
      const body = line.slice('#EXTINF:'.length);
      const commaIdx = body.indexOf(',');
      const durRaw = commaIdx >= 0 ? Number(body.slice(0, commaIdx).trim()) : -1;
      const display = commaIdx >= 0 ? body.slice(commaIdx + 1).trim() : '';
      pendingMeta = {
        durationSec: Number.isFinite(durRaw) && durRaw > 0 ? durRaw : null,
        title: display || null,
      };
      continue;
    }
    if (line.startsWith('#')) continue;

    let safeSourceUri = null;
    let urlBaseTitle = null;
    if (/^https?:\/\//i.test(line)) {
      try {
        const u = new URL(line);
        u.username = '';
        u.password = '';
        u.search = '';
        safeSourceUri = u.toString();
        urlBaseTitle = decodeURIComponent(u.pathname.split('/').pop() || '');
      } catch {
        safeSourceUri = null;
      }
    }

    if (pendingMeta?.title) {
      items.push({
        title: pendingMeta.title,
        durationSec: pendingMeta.durationSec,
        sourceUri: safeSourceUri,
      });
    } else {
      const base = urlBaseTitle || line.split(/[\\/]/).pop() || line;
      items.push({
        title: base.replace(/\.(?:mp3|m4a|flac|wav|ogg|opus|ts|m4s)$/i, ''),
        durationSec: null,
        sourceUri: safeSourceUri,
      });
    }
    pendingMeta = null;
    if (items.length > maxRows) {
      throw new MumrError(`M3U8 playlist exceeds maximum row limit (${maxRows}).`, {
        code: 'M3U_ROW_LIMIT_EXCEEDED',
        status: 413,
      });
    }
  }
  return items;
}
