import { EXTERNAL_METADATA_TTL_DAYS, MATCH_STATUS } from '../core/types.js';

export function mapToCanonicalRecord(normalizedTrack, matchResult, { enrichedBy = null, debug = false } = {}) {
  const bestCandidate = matchResult?.candidate || null;
  // Only assign canonicalTrackId for confirmed MATCHED hits (never let NEEDS_REVIEW shadow later MATCHED duplicates)
  const canonicalTrackId =
    matchResult?.status === MATCH_STATUS.MATCHED
      ? bestCandidate?.canonicalTrackId || bestCandidate?.sourceId || null
      : null;

  const ttlExpiresAt =
    normalizedTrack?.expiresAt ||
    (normalizedTrack?.sourceProvider === 'youtube'
      ? new Date(Date.now() + EXTERNAL_METADATA_TTL_DAYS * 86_400_000).toISOString()
      : null);

  const record = {
    originalIndex: normalizedTrack.originalIndex,
    sourceProvider: normalizedTrack.sourceProvider,
    sourceId: normalizedTrack.sourceId,
    sourceUri: normalizedTrack.sourceUri,
    normalized: {
      title: normalizedTrack.title,
      coreTitle: normalizedTrack.coreTitle,
      artists: normalizedTrack.artists,
      album: normalizedTrack.album,
      durationMs: normalizedTrack.durationMs,
      isrc: normalizedTrack.isrc,
      explicit: normalizedTrack.explicit,
      qualifiers: normalizedTrack.qualifiers,
      fingerprint: normalizedTrack.fingerprint,
    },
    status: matchResult?.status || MATCH_STATUS.UNMATCHED,
    matchMethod: matchResult?.matchMethod || 'NONE',
    confidence: matchResult?.confidence ?? 0,
    canonicalTrackId,
    matchedTrack: bestCandidate
      ? {
          canonicalTrackId: bestCandidate.canonicalTrackId || bestCandidate.sourceId || null,
          title: bestCandidate.title,
          artists: bestCandidate.artists,
          album: bestCandidate.album,
          durationMs: bestCandidate.durationMs,
          isrc: bestCandidate.isrc,
        }
      : null,
    conflicts: matchResult?.conflicts || [],
    candidates: (matchResult?.ranked || []).map((r) => ({
      canonicalTrackId: r.candidate?.canonicalTrackId || r.candidate?.sourceId || null,
      title: r.candidate?.title,
      artists: r.candidate?.artists,
      durationMs: r.candidate?.durationMs,
      isrc: r.candidate?.isrc,
      confidence: r.confidence,
      status: r.status,
      conflicts: r.conflicts,
    })),
    expiresAt: ttlExpiresAt,
  };

  if (debug) {
    record.provenance = {
      enrichedBy,
      breakdown: matchResult?.breakdown || null,
      durationDeltaMs: matchResult?.durationDeltaMs ?? null,
      distinctValidIsrc: Boolean(matchResult?.distinctValidIsrc),
    };
  }
  return record;
}
