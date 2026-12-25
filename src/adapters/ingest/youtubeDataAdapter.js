import { BaseIngestAdapter } from '../baseAdapter.js';
import { MumrError } from '../../core/errors.js';
import { EXTERNAL_METADATA_TTL_DAYS } from '../../core/types.js';
import { parseDurationMs } from '../../normalizers/metadataNormalizer.js';

export function extractYouTubePlaylistId(input) {
  const raw = String(input ?? '').trim();
  try {
    const u = new URL(raw);
    const listId = u.searchParams.get('list');
    if (listId && /^[A-Za-z0-9_-]{10,64}$/.test(listId)) return listId;
  } catch {
    // Plain ID fallback below
  }
  if (/^[A-Za-z0-9_-]{10,64}$/.test(raw)) return raw;
  throw new MumrError('Invalid YouTube playlist ID or URL.', {
    code: 'INVALID_YOUTUBE_PLAYLIST_ID',
    status: 400,
    provider: 'youtube',
  });
}

// Official YouTube Data API v3 two-step import (playlistItems.list + batched videos.list).
// Quota cost: 2 units per 50 tracks (zero search.list calls). Zero ISRC exposed by YouTube.
// Enforces 30-day TTL metadata stamp per YouTube API Services Developer Policies § III.E.
export class YouTubeDataAdapter extends BaseIngestAdapter {
  constructor({
    apiKey = null,
    apiBaseUrl = 'https://www.googleapis.com/youtube/v3',
    fetch: customFetch = globalThis.fetch,
    maxPages = 20,
  } = {}) {
    super('youtube');
    this.apiKey = apiKey;
    this.apiBaseUrl = String(apiBaseUrl).replace(/\/+$/, '');
    this.fetchImpl = customFetch;
    this.maxPages = maxPages;
  }

  async _getJson(urlStr, apiKey) {
    const res = await this.fetchImpl(urlStr, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-goog-api-key': apiKey,
      },
      redirect: 'manual',
    });
    if (res.status >= 300 && res.status < 400) {
      throw new MumrError('Unexpected redirect from YouTube Data API.', {
        code: 'YOUTUBE_REDIRECT_BLOCKED',
        status: 502,
        provider: 'youtube',
      });
    }
    const retryAfter = res.headers?.get?.('retry-after');
    if (!res.ok) {
      throw new MumrError(`YouTube Data API request failed (${res.status}).`, {
        code: 'YOUTUBE_API_ERROR',
        status: res.status,
        retryable: res.status === 429 || res.status >= 500,
        retryAfter: retryAfter ? Number(retryAfter) : null,
        provider: 'youtube',
      });
    }
    return res.json();
  }

  async fetchPlaylist(input, { apiKey = null } = {}) {
    const key = apiKey || this.apiKey;
    if (!key) {
      throw new MumrError(
        'YouTube Data API v3 key is required for direct playlist import (free 10,000 units/day Google Cloud quota).',
        { code: 'YOUTUBE_API_KEY_REQUIRED', status: 401, provider: 'youtube' }
      );
    }
    const playlistId = extractYouTubePlaylistId(input);
    const ttlExpiresAt = new Date(Date.now() + EXTERNAL_METADATA_TTL_DAYS * 86_400_000).toISOString();

    const metaUrl = new URL(`${this.apiBaseUrl}/playlists`);
    metaUrl.searchParams.set('part', 'snippet');
    metaUrl.searchParams.set('id', playlistId);
    const metaResp = await this._getJson(metaUrl.toString(), key);
    const metaItem = metaResp?.items?.[0]?.snippet || null;

    let pageToken = '';
    const seenTokens = new Set();
    let page = 0;
    let skippedPrivate = 0;
    let truncated = false;
    const rawItems = [];

    while (page < this.maxPages) {
      const url = new URL(`${this.apiBaseUrl}/playlistItems`);
      url.searchParams.set('part', 'snippet,contentDetails');
      url.searchParams.set('maxResults', '50');
      url.searchParams.set('playlistId', playlistId);
      if (pageToken) url.searchParams.set('pageToken', pageToken);

      const data = await this._getJson(url.toString(), key);
      if (!Array.isArray(data?.items)) {
        throw new MumrError('YouTube playlistItems response is malformed.', {
          code: 'YOUTUBE_MALFORMED_RESPONSE',
          status: 502,
          provider: 'youtube',
        });
      }
      const items = data.items;
      for (const item of items) {
        const title = item?.snippet?.title || '';
        const videoId = item?.contentDetails?.videoId || item?.snippet?.resourceId?.videoId || null;
        if (!videoId || title === 'Private video' || title === 'Deleted video') {
          skippedPrivate += 1;
          continue;
        }
        rawItems.push({
          videoId,
          title,
          // Never substitute playlist creator (snippet.channelTitle) as track artist
          channelTitle: item?.snippet?.videoOwnerChannelTitle || null,
          publishedAt: item?.snippet?.publishedAt || null,
        });
      }
      page += 1;
      const nextTok = data?.nextPageToken || '';
      if (!nextTok || seenTokens.has(nextTok)) {
        pageToken = '';
        break;
      }
      seenTokens.add(nextTok);
      pageToken = nextTok;
    }
    if (pageToken && page >= this.maxPages) truncated = true;

    // Batch videos.list up to 50 IDs per call for ISO 8601 durations (1 unit per 50 tracks)
    const durationMap = new Map();
    let videoBatches = 0;
    for (let i = 0; i < rawItems.length; i += 50) {
      const chunk = rawItems.slice(i, i + 50).map((it) => it.videoId);
      const vidUrl = new URL(`${this.apiBaseUrl}/videos`);
      vidUrl.searchParams.set('part', 'contentDetails');
      vidUrl.searchParams.set('id', chunk.join(','));
      const vidResp = await this._getJson(vidUrl.toString(), key);
      videoBatches += 1;
      for (const v of vidResp?.items || []) {
        if (v?.id) {
          durationMap.set(v.id, parseDurationMs(v.contentDetails?.duration));
        }
      }
    }

    const tracks = rawItems.map((it, idx) => ({
      originalIndex: idx,
      sourceProvider: 'youtube',
      sourceId: it.videoId,
      sourceUri: `https://music.youtube.com/watch?v=${encodeURIComponent(it.videoId)}`,
      title: it.title,
      channelTitle: it.channelTitle,
      artists: [],
      album: null,
      durationMs: durationMap.get(it.videoId) ?? null,
      isrc: null, // YouTube Data API v3 does not expose ISRC
      explicit: null,
      addedAt: it.publishedAt,
      expiresAt: ttlExpiresAt,
    }));

    return {
      sourceProvider: 'youtube',
      sourcePlaylistId: playlistId,
      title: metaItem?.title || 'Imported YouTube Playlist',
      description: metaItem?.description || '',
      owner: metaItem?.channelTitle || null,
      expiresAt: ttlExpiresAt,
      tracks,
      diagnostics: {
        pagesFetched: page,
        videoBatches,
        estimatedQuotaUnits: 1 + page + videoBatches,
        skippedPrivate,
        truncated,
        nextCursor: truncated ? pageToken : null,
      },
    };
  }
}
