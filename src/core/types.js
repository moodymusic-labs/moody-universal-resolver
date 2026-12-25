// Canonical domain constants for Moody Universal Music Resolver (MUMR).
// Never substitute made-up placeholder values for absent metadata: keep missing fields null.

export const MATCH_STATUS = Object.freeze({
  MATCHED: 'MATCHED',
  NEEDS_REVIEW: 'NEEDS_REVIEW',
  UNMATCHED: 'UNMATCHED',
});

export const MATCH_METHOD = Object.freeze({
  EXACT_ISRC: 'EXACT_ISRC',
  ISRC_SANITY_FLAG: 'ISRC_SANITY_FLAG',
  FUZZY_HIGH: 'FUZZY_HIGH',
  FUZZY_REVIEW: 'FUZZY_REVIEW',
  NONE: 'NONE',
});

export const DEDUPE_MODE = Object.freeze({
  NONE: 'NONE',
  CANONICAL_ID: 'CANONICAL_ID',
  ISRC_OR_FINGERPRINT: 'ISRC_OR_FINGERPRINT',
});

export const DEFAULT_THRESHOLDS = Object.freeze({
  fuzzyHigh: 0.86,
  fuzzyReview: 0.62,
  isrcDurationTolMs: 5000,
  fuzzyDurationFullMs: 2500,
  fuzzyDurationZeroMs: 15000,
});

// YouTube Data API v3 Policy § III.E: 30-day TTL on cached external metadata/IDs.
export const EXTERNAL_METADATA_TTL_DAYS = 30;
