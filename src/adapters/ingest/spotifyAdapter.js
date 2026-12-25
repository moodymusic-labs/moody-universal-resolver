import { BaseIngestAdapter } from '../baseAdapter.js';
import { MumrError } from '../../core/errors.js';
import { assertSameOriginApiUrl } from '../../security/safeParsers.js';

const SPOTIFY_PLAYLIST_URL_RE = /spotify\.com\/(?:intl-[a-z-]+\/)?playlist\/([A-Za-z0-9]+)/i;

export function extractSpotifyPlaylistId(input) {
  const raw = String(input ?? '').trim();
  const uriMatch = raw.match(/^spotify:playlist:([A-Za-z0-9]+)$/i);
  if (uriMatch) return uriMatch[1];
  const urlMatch = raw.match(SPOTIFY_PLAYLIST_URL_RE);
  if (urlMatch) return urlMatch[1];
  if (/^[A-Za-z0-9]{15,32}$/.test(raw)) return raw;
  throw new MumrError('Invalid Spotify playlist ID or URL.', {
    code: 'INVALID_SPOTIFY_PLAYLIST_ID',
    status: 400,
    provider: 'spotify',
  });
}

// Targets Spotify Web API Feb 2026+ `/v1/playlists/{id}/items` while reading `entry.item ?? entry.track`.
// `external_ids.isrc` is treated as optional/best-effort because Spotify flags it deprecated.
export class SpotifyAdapter extends BaseIngestAdapter {
  constructor({
    accessToken = null,
    market = null,
    apiBaseUrl = 'https://api.spotify.com/v1',
    fetch: customFetch = globalThis.fetch,
    maxPages = 20,
  } = {}) {
    super('spotify');
    this.accessToken = accessToken;
    this.market = market;
    this.apiBaseUrl = String(apiBaseUrl).replace(/\/+$/, '');
    this.fetchImpl = customFetch;
    this.maxPages = maxPages;
  }

  async _getJson(urlStr, token) {
    const safeUrl = assertSameOriginApiUrl(urlStr, this.apiBaseUrl, '/v1/playlists/');
    const res = await this.fetchImpl(safeUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      redirect: 'manual',
    });
    if (res.status >= 300 && res.status < 400) {
      throw new MumrError('Unexpected redirect from Spotify API.', {
        code: 'SPOTIFY_REDIRECT_BLOCKED',
        status: 502,
        provider: 'spotify',
      });
    }
    const retryAfter = res.headers?.get?.('retry-after');
    if (res.status === 429) {
      throw new MumrError('Spotify rate limit exceeded.', {
        code: 'SPOTIFY_RATE_LIMITED',
        status: 429,
        retryable: true,
        retryAfter: retryAfter ? Number(retryAfter) : null,
        provider: 'spotify',
      });
    }
    if (!res.ok) {
      throw new MumrError(`Spotify API request failed (${res.status}).`, {
        code: 'SPOTIFY_API_ERROR',
        status: res.status,
        retryable: res.status >= 500,
        provider: 'spotify',
      });
    }
    return res.json();
  }

  async fetchPlaylist(input, { accessToken = null, market = null } = {}) {
    const token = accessToken || this.accessToken;
    if (!token) {
      throw new MumrError(
        'Spotify OAuth access token is required for direct playlist import (or export via CSV with zero API keys).',
        { code: 'SPOTIFY_TOKEN_REQUIRED', status: 401, provider: 'spotify' }
      );
    }
    const playlistId = extractSpotifyPlaylistId(input);
    const effMarket = market || this.market;

    const metaUrl = new URL(`${this.apiBaseUrl}/playlists/${encodeURIComponent(playlistId)}`);
    if (effMarket) metaUrl.searchParams.set('market', effMarket);
    metaUrl.searchParams.set('fields', 'id,name,description,owner(display_name),snapshot_id,external_urls');
    const meta = await this._getJson(metaUrl.toString(), token);

    const itemsUrl = new URL(`${this.apiBaseUrl}/playlists/${encodeURIComponent(playlistId)}/items`);
    itemsUrl.searchParams.set('limit', '100');
    itemsUrl.searchParams.set('additional_types', 'track');
    if (effMarket) itemsUrl.searchParams.set('market', effMarket);

    let nextUrl = itemsUrl.toString();
    const seenUrls = new Set();
    let page = 0;
    let skippedLocal = 0;
    let skippedNull = 0;
    let truncated = false;
    const tracks = [];

    while (nextUrl && page < this.maxPages) {
      if (seenUrls.has(nextUrl)) break;
      seenUrls.add(nextUrl);
      const data = await this._getJson(nextUrl, token);
      if (!Array.isArray(data?.items)) {
        throw new MumrError('Spotify playlist items response is malformed.', {
          code: 'SPOTIFY_MALFORMED_RESPONSE',
          status: 502,
          provider: 'spotify',
        });
      }
      const entries = data.items;
      for (const entry of entries) {
        const track = entry?.item ?? entry?.track ?? null;
        if (!track || (track.type && track.type !== 'track')) {
          skippedNull += 1;
          continue;
        }
        if (entry?.is_local || track.is_local || String(track.uri || '').startsWith('spotify:local:')) {
          skippedLocal += 1;
          continue;
        }
        tracks.push({
          originalIndex: tracks.length,
          sourceProvider: 'spotify',
          sourceId: track.id || null,
          sourceUri: track.uri || track.external_urls?.spotify || null,
          title: track.name || '',
          artists: Array.isArray(track.artists) ? track.artists.map((a) => a?.name).filter(Boolean) : [],
          album: track.album?.name || null,
          durationMs: track.duration_ms ?? null,
          isrc: track.external_ids?.isrc || null,
          explicit: typeof track.explicit === 'boolean' ? track.explicit : null,
          releaseYear: track.album?.release_date ? Number(String(track.album.release_date).slice(0, 4)) : null,
          addedAt: entry?.added_at || null,
        });
      }
      nextUrl = data?.next || null;
      page += 1;
    }
    if (nextUrl && page >= this.maxPages) truncated = true;

    return {
      sourceProvider: 'spotify',
      sourcePlaylistId: meta?.id || playlistId,
      title: meta?.name || 'Imported Spotify Playlist',
      description: meta?.description || '',
      owner: meta?.owner?.display_name || null,
      tracks,
      diagnostics: { pagesFetched: page, skippedLocal, skippedNull, truncated, nextCursor: truncated ? nextUrl : null },
    };
  }
}
