import { BaseIngestAdapter } from '../baseAdapter.js';
import { MumrError } from '../../core/errors.js';
import { assertSameOriginApiUrl } from '../../security/safeParsers.js';

const APPLE_PLAYLIST_RE = /music\.apple\.com\/([a-z]{2})\/playlist\/[^/]+\/(pl\.[A-Za-z0-9.-]+)/i;

export function parseApplePlaylistRef(input, defaultStorefront = 'us') {
  const raw = String(input ?? '').trim();
  const match = raw.match(APPLE_PLAYLIST_RE);
  if (match) return { storefront: match[1].toLowerCase(), playlistId: match[2], isLibrary: false };
  if (/^p\.[A-Za-z0-9]+$/.test(raw)) return { storefront: defaultStorefront, playlistId: raw, isLibrary: true };
  if (/^pl\.[A-Za-z0-9.-]+$/.test(raw)) return { storefront: defaultStorefront, playlistId: raw, isLibrary: false };
  throw new MumrError('Invalid Apple Music playlist ID or URL.', {
    code: 'INVALID_APPLE_PLAYLIST_ID',
    status: 400,
    provider: 'apple_music',
  });
}

// Apple Music API adapter: ES256 developer JWT + optional Music-User-Token for library playlists.
// Native attributes.isrc and attributes.durationInMillis give highest-precision matching.
export class AppleMusicAdapter extends BaseIngestAdapter {
  constructor({
    developerToken = null,
    musicUserToken = null,
    defaultStorefront = 'us',
    apiBaseUrl = 'https://api.music.apple.com',
    fetch: customFetch = globalThis.fetch,
    maxPages = 20,
  } = {}) {
    super('apple_music');
    this.developerToken = developerToken;
    this.musicUserToken = musicUserToken;
    this.defaultStorefront = defaultStorefront;
    this.apiBaseUrl = String(apiBaseUrl).replace(/\/+$/, '');
    this.fetchImpl = customFetch;
    this.maxPages = maxPages;
  }

  async _getJson(urlStr, devToken, userToken) {
    const safeUrl = assertSameOriginApiUrl(urlStr, this.apiBaseUrl, '/v1/');
    const headers = {
      Accept: 'application/json',
      Authorization: `Bearer ${devToken}`,
    };
    if (userToken) headers['Music-User-Token'] = userToken;
    const res = await this.fetchImpl(safeUrl, { method: 'GET', headers, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) {
      throw new MumrError('Unexpected redirect from Apple Music API.', {
        code: 'APPLE_REDIRECT_BLOCKED',
        status: 502,
        provider: 'apple_music',
      });
    }
    if (!res.ok) {
      throw new MumrError(`Apple Music API request failed (${res.status}).`, {
        code: 'APPLE_MUSIC_API_ERROR',
        status: res.status,
        retryable: res.status === 429 || res.status >= 500,
        provider: 'apple_music',
      });
    }
    return res.json();
  }

  async fetchPlaylist(input, { developerToken = null, musicUserToken = null } = {}) {
    const devToken = developerToken || this.developerToken;
    const userToken = musicUserToken || this.musicUserToken;
    if (!devToken) {
      throw new MumrError(
        'Apple Music ES256 developer token is required (or export playlist XML/CSV with zero API keys).',
        { code: 'APPLE_DEV_TOKEN_REQUIRED', status: 401, provider: 'apple_music' }
      );
    }

    const ref = parseApplePlaylistRef(input, this.defaultStorefront);
    if (ref.isLibrary && !userToken) {
      throw new MumrError('Music-User-Token is required for Apple Music library playlists.', {
        code: 'APPLE_USER_TOKEN_REQUIRED',
        status: 401,
        provider: 'apple_music',
      });
    }

    const basePath = ref.isLibrary
      ? `/v1/me/library/playlists/${encodeURIComponent(ref.playlistId)}/tracks?include=catalog&limit=100`
      : `/v1/catalog/${encodeURIComponent(ref.storefront)}/playlists/${encodeURIComponent(ref.playlistId)}/tracks?limit=100`;

    let nextUrl = `${this.apiBaseUrl}${basePath}`;
    const seenUrls = new Set();
    let page = 0;
    let truncated = false;
    const tracks = [];

    while (nextUrl && page < this.maxPages) {
      if (seenUrls.has(nextUrl)) break;
      seenUrls.add(nextUrl);
      const data = await this._getJson(nextUrl, devToken, ref.isLibrary ? userToken : null);
      if (!Array.isArray(data?.data)) {
        throw new MumrError('Apple Music playlist response is malformed.', {
          code: 'APPLE_MALFORMED_RESPONSE',
          status: 502,
          provider: 'apple_music',
        });
      }
      const items = data.data;
      for (const item of items) {
        const cat = item?.relationships?.catalog?.data?.[0] || item;
        if (cat?.type && cat.type !== 'songs' && cat.type !== 'library-songs') continue;
        const attrs = { ...(item?.attributes || {}), ...(cat?.attributes || {}) };
        const contentRating = attrs.contentRating || null;
        tracks.push({
          originalIndex: tracks.length,
          sourceProvider: 'apple_music',
          sourceId: cat?.id || item?.id || null,
          sourceUri: attrs.url || null,
          title: attrs.name || '',
          artists: attrs.artistName ? [attrs.artistName] : [],
          album: attrs.albumName || null,
          durationMs: attrs.durationInMillis ?? null,
          isrc: attrs.isrc || null,
          explicit: contentRating === 'explicit' ? true : contentRating === 'clean' ? false : null,
          releaseYear: attrs.releaseDate ? Number(String(attrs.releaseDate).slice(0, 4)) : null,
        });
      }
      nextUrl = data?.next
        ? data.next.startsWith('http')
          ? data.next
          : `${this.apiBaseUrl}${data.next}`
        : null;
      page += 1;
    }
    if (nextUrl && page >= this.maxPages) truncated = true;

    return {
      sourceProvider: 'apple_music',
      sourcePlaylistId: ref.playlistId,
      title: `Apple Music Playlist (${ref.playlistId})`,
      description: '',
      owner: null,
      tracks,
      diagnostics: {
        pagesFetched: page,
        storefront: ref.storefront,
        isLibrary: ref.isLibrary,
        truncated,
        nextCursor: truncated ? nextUrl : null,
      },
    };
  }
}
