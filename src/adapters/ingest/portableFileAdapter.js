import { BaseIngestAdapter } from '../baseAdapter.js';
import { MumrError } from '../../core/errors.js';
import {
  assertSafeInputSize,
  parseAppleXmlPlistSafe,
  parseCsvBounded,
  parseM3u8Safe,
} from '../../security/safeParsers.js';

function pick(obj, keys) {
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
    const lowerKey = Object.keys(obj).find((ok) => ok.toLowerCase() === k.toLowerCase());
    if (lowerKey && obj[lowerKey] !== '') return obj[lowerKey];
  }
  return null;
}

function mapCsvOrJsonRow(row, index, sourceProvider = 'file') {
  const title = pick(row, ['title', 'track_name', 'Track Name', 'track', 'song', 'name', 'Name']);
  const artistRaw = pick(row, ['artists', 'artist', 'artist_name', 'Artist Name(s)', 'Artist']);
  const album = pick(row, ['album', 'album_name', 'Album Name', 'Album']);
  const isrc = pick(row, ['isrc', 'ISRC']);
  const durMs = pick(row, ['durationMs', 'duration_ms', 'Track Duration (ms)', 'Total Time']);
  const durAny = pick(row, ['duration', 'durationSec', 'duration_sec', 'length']);
  const explicit = pick(row, ['explicit', 'Explicit?', 'Explicit']);
  const sourceUri = pick(row, ['uri', 'Track URI', 'url', 'sourceUri']);
  const sourceId = pick(row, ['trackId', 'sourceId', 'id', 'Persistent ID']);
  const addedAt = pick(row, ['addedAt', 'added_at', 'Added At', 'addedDate']);
  const releaseDate = pick(row, ['releaseDate', 'Album Release Date', 'year', 'Year']);

  return {
    originalIndex: index,
    sourceProvider,
    sourceId: sourceId ? String(sourceId) : null,
    sourceUri: sourceUri ? String(sourceUri) : null,
    title: title ? String(title) : '',
    artists: Array.isArray(artistRaw) ? artistRaw : artistRaw ? [String(artistRaw)] : [],
    album: album ? String(album) : null,
    durationMs: durMs != null ? Number(durMs) : null,
    duration: durMs == null ? durAny : null,
    isrc: isrc ? String(isrc) : null,
    explicit,
    releaseYear: releaseDate ? Number(String(releaseDate).slice(0, 4)) : null,
    addedAt: addedAt ? String(addedAt) : null,
  };
}

export function detectPortableFormat(rawText, filename = '') {
  const ext = String(filename || '').toLowerCase();
  if (ext.endsWith('.json')) return 'json';
  if (ext.endsWith('.xml') || ext.endsWith('.plist')) return 'xml';
  if (ext.endsWith('.m3u') || ext.endsWith('.m3u8')) return 'm3u8';
  if (ext.endsWith('.csv') || ext.endsWith('.tsv')) return 'csv';

  const sample = String(rawText ?? '').trim().slice(0, 200);
  if (sample.startsWith('{') || sample.startsWith('[')) return 'json';
  if (sample.startsWith('<?xml') || sample.startsWith('<plist') || sample.includes('<key>')) return 'xml';
  if (sample.startsWith('#EXTM3U') || sample.startsWith('#EXTINF:')) return 'm3u8';
  return 'csv';
}

// Zero-API-key portable export ingestion: Exportify/Soundiiz/TuneMyMusic CSV, JSON,
// XXE-safe Apple Music/iTunes XML plist, and RFC 8216 M3U/M3U8.
export class PortableFileAdapter extends BaseIngestAdapter {
  constructor() {
    super('file');
  }

  async fetchPlaylist(input, { format = 'auto', filename = '', title = 'Imported Playlist' } = {}) {
    const rawText = typeof input === 'string' ? input : input?.content;
    const effFilename = filename || input?.filename || '';
    const effFormat = format === 'auto' ? detectPortableFormat(rawText, effFilename) : format;
    assertSafeInputSize(rawText);

    if (effFormat === 'json') {
      let parsed;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new MumrError('Invalid JSON playlist export.', { code: 'INVALID_JSON_EXPORT', status: 400, provider: 'file' });
      }
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.tracks) ? parsed.tracks : [];
      return {
        sourceProvider: 'json_export',
        sourcePlaylistId: parsed?.id || null,
        title: parsed?.title || parsed?.name || title,
        description: parsed?.description || '',
        owner: null,
        tracks: list.map((row, idx) => mapCsvOrJsonRow(row, idx, 'json_export')),
        diagnostics: { format: 'json', rawCount: list.length },
      };
    }

    if (effFormat === 'xml') {
      const items = parseAppleXmlPlistSafe(rawText);
      return {
        sourceProvider: 'apple_xml',
        sourcePlaylistId: null,
        title,
        description: '',
        owner: null,
        tracks: items.map((row, idx) => mapCsvOrJsonRow(row, idx, 'apple_xml')),
        diagnostics: { format: 'xml', rawCount: items.length },
      };
    }

    if (effFormat === 'm3u8' || effFormat === 'm3u') {
      const items = parseM3u8Safe(rawText);
      return {
        sourceProvider: 'm3u8',
        sourcePlaylistId: null,
        title,
        description: '',
        owner: null,
        tracks: items.map((item, idx) => ({
          originalIndex: idx,
          sourceProvider: 'm3u8',
          sourceId: null,
          sourceUri: item.sourceUri,
          title: item.title,
          artists: [],
          album: null,
          durationSec: item.durationSec,
          isrc: null,
          explicit: null,
        })),
        diagnostics: { format: 'm3u8', rawCount: items.length },
      };
    }

    const { rows } = parseCsvBounded(rawText);
    return {
      sourceProvider: 'csv_export',
      sourcePlaylistId: null,
      title,
      description: '',
      owner: null,
      tracks: rows.map((row, idx) => mapCsvOrJsonRow(row, idx, 'csv_export')),
      diagnostics: { format: 'csv', rawCount: rows.length },
    };
  }
}
