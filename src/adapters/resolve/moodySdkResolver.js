import { BaseCatalogResolver } from '../baseAdapter.js';
import { normalizeTrack } from '../../normalizers/metadataNormalizer.js';

function mapMoodySongToCandidate(song) {
  const id = String(song?.track_id || song?.id || '');
  const artistStr = song?.artist || song?.subtitle || '';
  return normalizeTrack({
    sourceProvider: 'moody',
    sourceId: id || null,
    title: song?.title || '',
    artists: artistStr ? [artistStr] : [],
    album: song?.album || null,
    durationSec: song?.duration_sec ?? song?.duration ?? null,
    isrc: song?.isrc_code || song?.isrc || null,
    explicit: typeof song?.explicit === 'boolean' ? song.explicit : null,
  });
}

// Resolves strictly against MOODY MUSIC's licensed API / @moodymusic/sdk.
// Never exposes internal upstream provider IDs or stores audio bytes.
export class MoodySdkResolver extends BaseCatalogResolver {
  constructor({
    baseUrl = 'https://api.moodymusic.xyz/api/v1',
    apiKey = null,
    accessToken = null,
    fetch: customFetch = globalThis.fetch,
    limit = 6,
  } = {}) {
    super('moody_sdk');
    this.baseUrl = String(baseUrl).replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.accessToken = accessToken;
    this.fetchImpl = customFetch;
    this.limit = limit;
  }

  async _search(query) {
    const url = new URL(`${this.baseUrl}/search`);
    url.searchParams.set('q', query);
    url.searchParams.set('type', 'songs');
    url.searchParams.set('limit', String(this.limit));
    const headers = { Accept: 'application/json' };
    if (this.apiKey) headers['X-Moody-Api-Key'] = this.apiKey;
    if (this.accessToken) headers.Authorization = `Bearer ${this.accessToken}`;
    const res = await this.fetchImpl(url.toString(), { method: 'GET', headers });
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    const songs = Array.isArray(data?.songs) ? data.songs : Array.isArray(data?.results?.songs) ? data.results.songs : [];
    return songs.map(mapMoodySongToCandidate).filter((c) => c.sourceId);
  }

  async findByIsrc(isrc) {
    const candidates = await this._search(isrc);
    return candidates.filter((c) => c.isrc === isrc);
  }

  async searchCandidates(normalizedTrack) {
    const query = [normalizedTrack?.coreTitle, normalizedTrack?.artists?.[0]].filter(Boolean).join(' ').trim();
    if (!query) return [];
    return this._search(query);
  }
}
