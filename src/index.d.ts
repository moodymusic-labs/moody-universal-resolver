export type MatchStatus = 'MATCHED' | 'NEEDS_REVIEW' | 'UNMATCHED';
export type MatchMethod = 'EXACT_ISRC' | 'ISRC_SANITY_FLAG' | 'FUZZY_HIGH' | 'FUZZY_REVIEW' | 'NONE';
export type DedupeMode = 'NONE' | 'CANONICAL_ID' | 'ISRC_OR_FINGERPRINT';

export const MATCH_STATUS: Readonly<Record<MatchStatus, MatchStatus>>;
export const MATCH_METHOD: Readonly<Record<MatchMethod, MatchMethod>>;
export const DEDUPE_MODE: Readonly<Record<DedupeMode, DedupeMode>>;
export const DEFAULT_THRESHOLDS: Readonly<MumrThresholds>;
export const EXTERNAL_METADATA_TTL_DAYS: number;

export interface MumrThresholds {
  fuzzyHigh: number;
  fuzzyReview: number;
  isrcDurationTolMs: number;
  fuzzyDurationFullMs: number;
  fuzzyDurationZeroMs: number;
}

export class MumrError extends Error {
  code: string;
  status: number;
  retryable: boolean;
  retryAfter: number | null;
  provider: string | null;
  details: unknown;
  constructor(
    message: string,
    options?: {
      code?: string;
      status?: number;
      retryable?: boolean;
      retryAfter?: number | null;
      provider?: string | null;
      details?: unknown;
    }
  );
}

export interface RawTrack {
  originalIndex?: number;
  sourceProvider?: string;
  sourceId?: string | null;
  sourceUri?: string | null;
  title?: string;
  artists?: string[] | string;
  channelTitle?: string | null;
  album?: string | null;
  durationMs?: number | null;
  durationSec?: number | null;
  duration?: number | string | null;
  isrc?: string | null;
  explicit?: boolean | string | number | null;
  releaseYear?: number | null;
  addedAt?: string | null;
}

export interface NormalizedTrack {
  originalIndex: number;
  sourceProvider: string;
  sourceId: string | null;
  sourceUri: string | null;
  title: string;
  coreTitle: string;
  normalizedTitle: string;
  foldedTitle: string;
  artists: string[];
  normalizedArtists: string[];
  album: string | null;
  durationMs: number | null;
  isrc: string | null;
  explicit: boolean | null;
  qualifiers: string[];
  releaseYear: number | null;
  fingerprint: string | null;
  isLocal: boolean;
  isTopicChannel: boolean;
  addedAt: string | null;
}

export interface SourcePlaylist {
  sourceProvider: string;
  sourcePlaylistId: string | null;
  title: string;
  description: string;
  owner: string | null;
  expiresAt?: string | null;
  tracks: RawTrack[];
  diagnostics?: Record<string, unknown>;
}

export interface MigrationReport {
  playlist: {
    title: string;
    description: string;
    sourceProvider: string;
    sourcePlaylistId: string | null;
    owner: string | null;
    expiresAt: string | null;
  };
  dedupeMode: DedupeMode;
  dryRun: boolean;
  items: Array<Record<string, unknown>>;
  duplicates: Array<{ originalIndex: number; title: string; reason: string; dedupeKey: string }>;
  stats: {
    total: number;
    finalCount: number;
    matched: number;
    needsReview: number;
    unmatched: number;
    duplicatesRemoved: number;
  };
  diagnostics: Record<string, unknown>;
}

export class BaseIngestAdapter {
  name: string;
  constructor(name: string);
  fetchPlaylist(input: unknown, options?: Record<string, unknown>): Promise<SourcePlaylist>;
}

export class BaseCatalogResolver {
  name: string;
  constructor(name: string);
  findByIsrc(isrc: string): Promise<NormalizedTrack[]>;
  searchCandidates(normalizedTrack: NormalizedTrack, options?: Record<string, unknown>): Promise<NormalizedTrack[]>;
}

export class CircuitBreaker {
  constructor(options?: { failureThreshold?: number; cooldownMs?: number; now?: () => number });
  isOpen(): boolean;
  recordSuccess(): void;
  recordFailure(): void;
  execute<T>(providerName: string, fn: () => Promise<T>): Promise<T>;
}

export class SpotifyAdapter extends BaseIngestAdapter {
  constructor(options?: {
    accessToken?: string | null;
    market?: string | null;
    apiBaseUrl?: string;
    fetch?: typeof globalThis.fetch;
    maxPages?: number;
  });
}

export class YouTubeDataAdapter extends BaseIngestAdapter {
  constructor(options?: {
    apiKey?: string | null;
    apiBaseUrl?: string;
    fetch?: typeof globalThis.fetch;
    maxPages?: number;
  });
}

export class AppleMusicAdapter extends BaseIngestAdapter {
  constructor(options?: {
    developerToken?: string | null;
    musicUserToken?: string | null;
    defaultStorefront?: string;
    apiBaseUrl?: string;
    fetch?: typeof globalThis.fetch;
    maxPages?: number;
  });
}

export class PublicUrlAdapter extends BaseIngestAdapter {
  constructor(options?: {
    linkPreviewer?: ((url: string) => Promise<{ title?: string | null; description?: string | null; image?: string | null; siteName?: string | null }>) | null;
    allowLocalhostHttp?: boolean;
  });
}

export class PortableFileAdapter extends BaseIngestAdapter {}

export class PublicMetadataEnricher {
  constructor(options?: {
    userAgent?: string;
    fetch?: typeof globalThis.fetch;
    enableMusicBrainz?: boolean;
    enableItunes?: boolean;
    enableDeezer?: boolean;
    circuitBreaker?: CircuitBreaker;
  });
  enrichTrack(normalizedTrack: NormalizedTrack): Promise<{ track: NormalizedTrack; enrichedBy: string | null }>;
}

export class MoodySdkResolver extends BaseCatalogResolver {
  constructor(options?: {
    baseUrl?: string;
    apiKey?: string | null;
    accessToken?: string | null;
    fetch?: typeof globalThis.fetch;
    limit?: number;
  });
}

export class InMemoryResolver extends BaseCatalogResolver {
  constructor(catalogTracks?: Array<RawTrack & { canonicalTrackId?: string; id?: string }>);
}

export class MumrEngine {
  constructor(options?: {
    ingestAdapters?: BaseIngestAdapter[];
    catalogResolver?: BaseCatalogResolver | null;
    enricher?: PublicMetadataEnricher | null;
    dedupeMode?: DedupeMode;
    thresholds?: Partial<MumrThresholds>;
    debug?: boolean;
  });
  registerAdapter(adapter: BaseIngestAdapter): this;
  resolveTrack(
    rawTrack: RawTrack,
    options?: { index?: number; useEnricher?: boolean; debug?: boolean }
  ): Promise<Record<string, unknown>>;
  migratePlaylist(options: {
    source: string;
    input: unknown;
    options?: Record<string, unknown>;
    dedupeMode?: DedupeMode;
    dryRun?: boolean;
    useEnricher?: boolean;
    debug?: boolean;
    onProgress?: ((info: { done: number; total: number; item: Record<string, unknown> }) => void) | null;
  }): Promise<MigrationReport>;
}

export function normalizeIsrc(raw: unknown): string | null;
export function isValidIsrc(raw: unknown): boolean;
export function formatIsrc(raw: unknown): string | null;
export function normalizeText(raw: unknown): string;
export function foldHinglishPhonetics(raw: unknown): string;
export function extractVersionQualifiers(rawTitle: unknown): string[];
export function parseTitleAndArtists(
  rawTitle: unknown,
  rawArtists?: string[] | string,
  options?: { channelTitle?: string | null }
): { title: string; coreTitle: string; artists: string[]; qualifiers: string[]; isTopicChannel: boolean };
export function parseDurationMs(raw: unknown, options?: { unit?: 'auto' | 'ms' | 'sec' }): number | null;
export function normalizeTrack(rawTrack: RawTrack, index?: number): NormalizedTrack;
export function deduplicateItems<T extends Record<string, any>>(
  items: T[],
  mode?: DedupeMode
): { unique: T[]; removed: Array<{ originalIndex: number; title: string; reason: string; dedupeKey: string }> };
export function reconstructPlaylist(options: {
  sourcePlaylist?: Partial<SourcePlaylist>;
  resolvedItems?: Array<Record<string, any>>;
  dedupeMode?: DedupeMode;
  dryRun?: boolean;
  diagnostics?: Record<string, unknown>;
}): MigrationReport;
export function parseCsvBounded(rawInput: string, options?: { maxBytes?: number; maxRows?: number }): { headers: string[]; rows: Array<Record<string, string>> };
export function parseAppleXmlPlistSafe(rawInput: string, options?: { maxBytes?: number; maxRows?: number }): Array<Record<string, unknown>>;
export function parseM3u8Safe(rawInput: string, options?: { maxBytes?: number; maxRows?: number }): Array<{ title: string; durationSec: number | null; sourceUri: string | null }>;
export function assertSafeHttpsUrl(rawUrl: string, options?: { allowLocalhostHttp?: boolean }): URL;
export function assertSameOriginApiUrl(nextUrlStr: string, apiBaseUrl: string, expectedPathPrefix?: string): string;
