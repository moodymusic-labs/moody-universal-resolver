import { normalizeIsrc } from './isrc.js';
import { foldHinglishPhonetics, normalizeText } from './hinglish.js';
import { extractVersionQualifiers, parseTitleAndArtists } from './titleNormalizer.js';

export function parseDurationMs(raw, { unit = 'auto' } = {}) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'string' && /^P/i.test(raw.trim())) {
    const match = raw.trim().toUpperCase().match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/);
    if (!match) return null;
    const h = Number(match[1] || 0);
    const m = Number(match[2] || 0);
    const s = Number(match[3] || 0);
    const total = Math.round((h * 3600 + m * 60 + s) * 1000);
    return Number.isFinite(total) && total > 0 ? total : null;
  }
  if (typeof raw === 'string' && /^\d+:\d{2}(?::\d{2})?$/.test(raw.trim())) {
    const parts = raw.trim().split(':').map(Number);
    const sec = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
    return sec > 0 ? sec * 1000 : null;
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  if (unit === 'ms') return Math.round(num);
  if (unit === 'sec') return Math.round(num * 1000);
  // Auto heuristic for Soundiiz/CSV exports: < 1800 is overwhelmingly seconds
  return num < 1800 ? Math.round(num * 1000) : Math.round(num);
}

export function normalizeExplicitFlag(raw) {
  if (raw === true || raw === 'true' || raw === 'TRUE' || raw === '1' || raw === 1 || raw === 'explicit') {
    return true;
  }
  if (raw === false || raw === 'false' || raw === 'FALSE' || raw === '0' || raw === 0 || raw === 'clean') {
    return false;
  }
  return null;
}

export function normalizeTrack(rawTrack, index = 0) {
  const parsed = parseTitleAndArtists(rawTrack?.title ?? '', rawTrack?.artists ?? [], {
    channelTitle: rawTrack?.channelTitle ?? null,
  });
  const explicit = normalizeExplicitFlag(rawTrack?.explicit);
  const qualifiers = new Set([...parsed.qualifiers, ...extractVersionQualifiers(rawTrack?.album ?? '')]);
  if (explicit === true) qualifiers.add('explicit');
  if (explicit === false) qualifiers.add('clean');

  const durationMs =
    rawTrack?.durationMs != null
      ? parseDurationMs(rawTrack.durationMs, { unit: 'ms' })
      : parseDurationMs(rawTrack?.durationSec ?? rawTrack?.duration, {
          unit: rawTrack?.durationSec != null ? 'sec' : 'auto',
        });

  const normalizedTitle = normalizeText(parsed.coreTitle);
  const foldedTitle = foldHinglishPhonetics(parsed.coreTitle);
  const normalizedArtists = parsed.artists.map((a) => normalizeText(a)).filter(Boolean);
  const isrc = normalizeIsrc(rawTrack?.isrc);
  const album = rawTrack?.album ? String(rawTrack.album).trim() : null;

  const titleKey = foldedTitle || normalizedTitle;
  const artistKey = normalizedArtists.slice(0, 2).sort().join('|');
  const qualifierKey = [...qualifiers].sort().join(',');
  // Require both title and artist for a fallback fingerprint (never artist-only!)
  const fingerprintBase =
    titleKey && artistKey ? [titleKey, artistKey, qualifierKey].filter(Boolean).join('::') : null;

  return {
    originalIndex: rawTrack?.originalIndex ?? index,
    sourceProvider: String(rawTrack?.sourceProvider || 'unknown').toLowerCase(),
    sourceId: rawTrack?.sourceId ? String(rawTrack.sourceId) : null,
    sourceUri: rawTrack?.sourceUri ? String(rawTrack.sourceUri) : null,
    title: parsed.title,
    coreTitle: parsed.coreTitle,
    normalizedTitle,
    foldedTitle,
    artists: parsed.artists,
    normalizedArtists,
    album,
    durationMs,
    isrc,
    explicit,
    qualifiers: [...qualifiers].sort(),
    releaseYear:
      rawTrack?.releaseYear != null && Number.isFinite(Number(rawTrack.releaseYear))
        ? Number(rawTrack.releaseYear)
        : null,
    fingerprint: fingerprintBase || null,
    isLocal: Boolean(rawTrack?.isLocal),
    isTopicChannel: parsed.isTopicChannel,
    addedAt: rawTrack?.addedAt ? String(rawTrack.addedAt) : null,
    expiresAt: rawTrack?.expiresAt ? String(rawTrack.expiresAt) : null,
  };
}
