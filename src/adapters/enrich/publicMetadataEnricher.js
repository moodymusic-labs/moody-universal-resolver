import { CircuitBreaker } from '../circuitBreaker.js';
import { normalizeIsrc } from '../../normalizers/isrc.js';

// Free, zero-API-key metadata enricher using public read-only endpoints:
// MusicBrainz (1 req/s User-Agent required), iTunes Search API, and Deezer public API.
// Strictly metadata only — zero audio files stored or streamed.
export class PublicMetadataEnricher {
  constructor({
    userAgent = 'MoodyUniversalMusicResolver/1.0 (+https://moodymusic.xyz)',
    fetch: customFetch = globalThis.fetch,
    enableMusicBrainz = true,
    enableItunes = true,
    enableDeezer = true,
    circuitBreaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 60_000 }),
  } = {}) {
    this.userAgent = userAgent;
    this.fetchImpl = customFetch;
    this.enableMusicBrainz = enableMusicBrainz;
    this.enableItunes = enableItunes;
    this.enableDeezer = enableDeezer;
    this.breaker = circuitBreaker;
  }

  async enrichTrack(normalizedTrack) {
    if (!normalizedTrack || normalizedTrack.isrc) return { track: normalizedTrack, enrichedBy: null };
    const q = [normalizedTrack.coreTitle, normalizedTrack.artists[0]].filter(Boolean).join(' ').trim();
    if (!q) return { track: normalizedTrack, enrichedBy: null };

    // 1. MusicBrainz recording lookup (public ISRC enrichment, no key needed)
    if (this.enableMusicBrainz) {
      try {
        const mbUrl = new URL('https://musicbrainz.org/ws/2/recording/');
        mbUrl.searchParams.set('query', `recording:"${normalizedTrack.coreTitle}"${normalizedTrack.artists[0] ? ` AND artist:"${normalizedTrack.artists[0]}"` : ''}`);
        mbUrl.searchParams.set('fmt', 'json');
        mbUrl.searchParams.set('limit', '3');
        const data = await this.breaker.execute('musicbrainz', async () => {
          const res = await this.fetchImpl(mbUrl.toString(), {
            headers: { Accept: 'application/json', 'User-Agent': this.userAgent },
          });
          if (!res.ok) throw new Error(`MusicBrainz HTTP ${res.status}`);
          return res.json();
        });
        const firstWithIsrc = (data?.recordings || []).find((r) => Array.isArray(r.isrcs) && r.isrcs.length > 0);
        const foundIsrc = firstWithIsrc ? normalizeIsrc(firstWithIsrc.isrcs[0]) : null;
        if (foundIsrc) {
          return {
            track: { ...normalizedTrack, isrc: foundIsrc, durationMs: normalizedTrack.durationMs ?? (firstWithIsrc.length || null) },
            enrichedBy: 'musicbrainz',
          };
        }
      } catch {
        // Non-fatal: continue to next free enricher
      }
    }

    // 2. Deezer public read-only metadata API (zero audio)
    if (this.enableDeezer) {
      try {
        const dzUrl = new URL('https://api.deezer.com/search');
        dzUrl.searchParams.set('q', q);
        dzUrl.searchParams.set('limit', '3');
        const data = await this.breaker.execute('deezer', async () => {
          const res = await this.fetchImpl(dzUrl.toString(), { headers: { Accept: 'application/json' } });
          if (!res.ok) throw new Error(`Deezer HTTP ${res.status}`);
          return res.json();
        });
        const hit = (data?.data || [])[0];
        if (hit?.isrc) {
          const foundIsrc = normalizeIsrc(hit.isrc);
          if (foundIsrc) {
            return {
              track: {
                ...normalizedTrack,
                isrc: foundIsrc,
                durationMs: normalizedTrack.durationMs ?? (hit.duration ? hit.duration * 1000 : null),
                album: normalizedTrack.album || hit.album?.title || null,
              },
              enrichedBy: 'deezer_public',
            };
          }
        }
      } catch {
        // Non-fatal
      }
    }

    // 3. iTunes Search API (free public duration/album metadata fallback)
    if (this.enableItunes) {
      try {
        const itUrl = new URL('https://itunes.apple.com/search');
        itUrl.searchParams.set('term', q);
        itUrl.searchParams.set('entity', 'song');
        itUrl.searchParams.set('limit', '3');
        const data = await this.breaker.execute('itunes', async () => {
          const res = await this.fetchImpl(itUrl.toString(), { headers: { Accept: 'application/json' } });
          if (!res.ok) throw new Error(`iTunes HTTP ${res.status}`);
          return res.json();
        });
        const hit = (data?.results || [])[0];
        if (hit) {
          return {
            track: {
              ...normalizedTrack,
              durationMs: normalizedTrack.durationMs ?? (hit.trackTimeMillis || null),
              album: normalizedTrack.album || hit.collectionName || null,
            },
            enrichedBy: 'itunes_public',
          };
        }
      } catch {
        // Non-fatal
      }
    }

    return { track: normalizedTrack, enrichedBy: null };
  }
}
