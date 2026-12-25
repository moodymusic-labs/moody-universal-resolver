import { DEDUPE_MODE, DEFAULT_THRESHOLDS, MATCH_STATUS } from './types.js';
import { MumrError } from './errors.js';
import { normalizeTrack } from '../normalizers/metadataNormalizer.js';
import { matchByIsrc } from '../matchers/isrcMatcher.js';
import { matchByFuzzy } from '../matchers/fuzzyMatcher.js';
import { mapToCanonicalRecord } from '../reconstruct/canonicalMapper.js';
import { reconstructPlaylist } from '../reconstruct/playlistReconstructor.js';
import { CircuitBreaker } from '../adapters/circuitBreaker.js';

export class MumrEngine {
  constructor({
    ingestAdapters = [],
    catalogResolver = null,
    enricher = null,
    dedupeMode = DEDUPE_MODE.CANONICAL_ID,
    thresholds = {},
    debug = false,
  } = {}) {
    this.adapters = new Map();
    this.breakers = new Map();
    for (const adapter of ingestAdapters) {
      this.registerAdapter(adapter);
    }
    this.catalogResolver = catalogResolver;
    this.enricher = enricher;
    this.dedupeMode = dedupeMode;
    this.thresholds = { ...DEFAULT_THRESHOLDS, ...thresholds };
    this.debug = Boolean(debug);
  }

  registerAdapter(adapter) {
    if (!adapter?.name) {
      throw new MumrError('Ingest adapter must expose a name property.', { code: 'INVALID_ADAPTER', status: 400 });
    }
    const key = String(adapter.name).toLowerCase();
    this.adapters.set(key, adapter);
    if (!this.breakers.has(key)) {
      this.breakers.set(key, new CircuitBreaker({ failureThreshold: 3, cooldownMs: 60_000 }));
    }
    return this;
  }

  async resolveTrack(rawTrack, { index = 0, useEnricher = true, debug = this.debug } = {}) {
    let normalized = normalizeTrack(rawTrack, index);
    let enrichedBy = null;

    if (useEnricher && this.enricher && !normalized.isrc) {
      const enriched = await this.enricher.enrichTrack(normalized);
      normalized = enriched.track || normalized;
      enrichedBy = enriched.enrichedBy || null;
    }

    if (!this.catalogResolver) {
      return mapToCanonicalRecord(normalized, { status: MATCH_STATUS.UNMATCHED, matchMethod: 'NONE', confidence: 0 }, { enrichedBy, debug });
    }

    // Tier 1: ISO 3901 ISRC match with explicit/duration sanity guard
    let isrcMatch = null;
    if (normalized.isrc) {
      const isrcCandidates = await this.catalogResolver.findByIsrc(normalized.isrc);
      isrcMatch = matchByIsrc(normalized, isrcCandidates, this.thresholds);
      if (isrcMatch && isrcMatch.status === MATCH_STATUS.MATCHED) {
        return mapToCanonicalRecord(normalized, isrcMatch, { enrichedBy, debug });
      }
    }

    // Tier 2: Weighted fuzzy matching (always preserves version qualifiers & penalizes differing ISRCs)
    const fuzzyCandidates = await this.catalogResolver.searchCandidates(normalized);
    const fuzzy = matchByFuzzy(normalized, fuzzyCandidates, this.thresholds);

    let chosen = isrcMatch || fuzzy.best || { status: MATCH_STATUS.UNMATCHED, matchMethod: 'NONE', confidence: 0 };
    // Never let a fuzzy hit silently auto-promote past a conflict-flagged ISRC hit
    if (isrcMatch && isrcMatch.status === MATCH_STATUS.NEEDS_REVIEW) {
      chosen = isrcMatch;
    }
    chosen = { ...chosen, ranked: fuzzy.ranked };

    return mapToCanonicalRecord(normalized, chosen, { enrichedBy, debug });
  }

  async migratePlaylist({
    source,
    input,
    options = {},
    dedupeMode = this.dedupeMode,
    dryRun = false,
    useEnricher = true,
    debug = this.debug,
    onProgress = null,
  } = {}) {
    const adapterKey = String(source || '').toLowerCase();
    const adapter = this.adapters.get(adapterKey);
    if (!adapter) {
      throw new MumrError(`No ingest adapter registered for source "${source}".`, {
        code: 'UNKNOWN_SOURCE_ADAPTER',
        status: 400,
      });
    }

    const breaker = this.breakers.get(adapterKey);
    const sourcePlaylist = await breaker.execute(adapterKey, () => adapter.fetchPlaylist(input, options));
    const rawTracks = Array.isArray(sourcePlaylist?.tracks) ? sourcePlaylist.tracks : [];
    const resolvedItems = [];

    for (let i = 0; i < rawTracks.length; i += 1) {
      const record = await this.resolveTrack(rawTracks[i], { index: i, useEnricher, debug });
      resolvedItems.push(record);
      if (typeof onProgress === 'function') {
        onProgress({ done: i + 1, total: rawTracks.length, item: record });
      }
    }

    return reconstructPlaylist({
      sourcePlaylist,
      resolvedItems,
      dedupeMode,
      dryRun,
      diagnostics: sourcePlaylist?.diagnostics || {},
    });
  }
}
