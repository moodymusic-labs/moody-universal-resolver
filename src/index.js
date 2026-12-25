export { MumrEngine } from './core/pipeline.js';
export { MumrError } from './core/errors.js';
export {
  MATCH_STATUS,
  MATCH_METHOD,
  DEDUPE_MODE,
  DEFAULT_THRESHOLDS,
  EXTERNAL_METADATA_TTL_DAYS,
} from './core/types.js';

export { normalizeIsrc, isValidIsrc, formatIsrc } from './normalizers/isrc.js';
export { normalizeText, foldHinglishPhonetics } from './normalizers/hinglish.js';
export {
  extractVersionQualifiers,
  cleanArtistName,
  splitArtistList,
  parseTitleAndArtists,
} from './normalizers/titleNormalizer.js';
export {
  parseDurationMs,
  normalizeExplicitFlag,
  normalizeTrack,
} from './normalizers/metadataNormalizer.js';

export {
  buildTrigrams,
  trigramJaccard,
  damerauLevenshtein,
  scoreStringSimilarity,
  scoreArtistOverlap,
} from './matchers/similarity.js';
export { detectQualifierConflict, matchByIsrc } from './matchers/isrcMatcher.js';
export { scoreFuzzyMatch, matchByFuzzy } from './matchers/fuzzyMatcher.js';

export { BaseIngestAdapter, BaseCatalogResolver } from './adapters/baseAdapter.js';
export { CircuitBreaker } from './adapters/circuitBreaker.js';
export { SpotifyAdapter, extractSpotifyPlaylistId } from './adapters/ingest/spotifyAdapter.js';
export { YouTubeDataAdapter, extractYouTubePlaylistId } from './adapters/ingest/youtubeDataAdapter.js';
export { AppleMusicAdapter, parseApplePlaylistRef } from './adapters/ingest/appleMusicAdapter.js';
export { PublicUrlAdapter } from './adapters/ingest/publicUrlAdapter.js';
export { PortableFileAdapter, detectPortableFormat } from './adapters/ingest/portableFileAdapter.js';
export { PublicMetadataEnricher } from './adapters/enrich/publicMetadataEnricher.js';
export { MoodySdkResolver } from './adapters/resolve/moodySdkResolver.js';
export { InMemoryResolver } from './adapters/resolve/inMemoryResolver.js';

export { mapToCanonicalRecord } from './reconstruct/canonicalMapper.js';
export { deduplicateItems } from './reconstruct/deduplicator.js';
export { reconstructPlaylist } from './reconstruct/playlistReconstructor.js';

export {
  parseCsvBounded,
  parseAppleXmlPlistSafe,
  parseM3u8Safe,
  assertSafeHttpsUrl,
  assertSameOriginApiUrl,
  assertSafeInputSize,
} from './security/safeParsers.js';
