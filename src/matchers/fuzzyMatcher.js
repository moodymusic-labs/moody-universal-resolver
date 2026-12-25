import { DEFAULT_THRESHOLDS, MATCH_METHOD, MATCH_STATUS } from '../core/types.js';
import { normalizeIsrc } from '../normalizers/isrc.js';
import { detectQualifierConflict } from './isrcMatcher.js';
import { scoreArtistOverlap, scoreStringSimilarity } from './similarity.js';

function scoreDuration(srcMs, candMs, thresholds) {
  if (srcMs == null || candMs == null) return 0.5; // Neutral when missing; never invent certainty
  const delta = Math.abs(srcMs - candMs);
  const fullMs = thresholds?.fuzzyDurationFullMs ?? DEFAULT_THRESHOLDS.fuzzyDurationFullMs;
  const zeroMs = thresholds?.fuzzyDurationZeroMs ?? DEFAULT_THRESHOLDS.fuzzyDurationZeroMs;
  if (delta <= fullMs) return 1.0;
  if (delta >= zeroMs) return 0.0;
  return 1 - (delta - fullMs) / (zeroMs - fullMs);
}

export function scoreFuzzyMatch(sourceTrack, candidateTrack, thresholds = DEFAULT_THRESHOLDS) {
  const titleScore = scoreStringSimilarity(
    sourceTrack?.coreTitle || sourceTrack?.title,
    candidateTrack?.coreTitle || candidateTrack?.title
  );
  const artistScore = scoreArtistOverlap(sourceTrack?.artists || [], candidateTrack?.artists || []);
  const durationScore = scoreDuration(sourceTrack?.durationMs, candidateTrack?.durationMs, thresholds);
  const albumScore =
    sourceTrack?.album && candidateTrack?.album
      ? scoreStringSimilarity(sourceTrack.album, candidateTrack.album)
      : 0.5;

  const conflicts = [...detectQualifierConflict(sourceTrack, candidateTrack)];
  if (
    sourceTrack?.durationMs != null &&
    candidateTrack?.durationMs != null &&
    Math.abs(sourceTrack.durationMs - candidateTrack.durationMs) >
      (thresholds?.fuzzyDurationZeroMs ?? DEFAULT_THRESHOLDS.fuzzyDurationZeroMs)
  ) {
    conflicts.push('duration_mismatch');
  }
  const srcIsrc = normalizeIsrc(sourceTrack?.isrc);
  const candIsrc = normalizeIsrc(candidateTrack?.isrc);
  const distinctValidIsrc = Boolean(srcIsrc && candIsrc && srcIsrc !== candIsrc);

  // Weighted composite: Title 0.45 + Artist 0.30 + Duration 0.15 + Album 0.10
  let rawScore = titleScore * 0.45 + artistScore * 0.3 + durationScore * 0.15 + albumScore * 0.1;

  // Apply explicit penalties so remixes / radio edits / explicit-vs-clean / differing ISRCs never auto-merge
  if (conflicts.length > 0) {
    rawScore -= Math.min(0.32, conflicts.length * 0.16);
  }
  if (distinctValidIsrc) {
    rawScore -= 0.08;
  }
  const confidence = Number(Math.max(0, Math.min(0.99, rawScore)).toFixed(4));

  const highThreshold = thresholds?.fuzzyHigh ?? DEFAULT_THRESHOLDS.fuzzyHigh;
  const reviewThreshold = thresholds?.fuzzyReview ?? DEFAULT_THRESHOLDS.fuzzyReview;
  const hasBlockingFlag = conflicts.length > 0 || distinctValidIsrc;

  let status = MATCH_STATUS.UNMATCHED;
  let matchMethod = MATCH_METHOD.NONE;
  if (confidence >= highThreshold && !hasBlockingFlag) {
    status = MATCH_STATUS.MATCHED;
    matchMethod = MATCH_METHOD.FUZZY_HIGH;
  } else if (confidence >= reviewThreshold) {
    status = MATCH_STATUS.NEEDS_REVIEW;
    matchMethod = MATCH_METHOD.FUZZY_REVIEW;
  }

  return {
    candidate: candidateTrack,
    confidence,
    status,
    matchMethod,
    conflicts,
    distinctValidIsrc,
    breakdown: {
      title: Number(titleScore.toFixed(4)),
      artist: Number(artistScore.toFixed(4)),
      duration: Number(durationScore.toFixed(4)),
      album: Number(albumScore.toFixed(4)),
    },
  };
}

export function matchByFuzzy(sourceTrack, candidates = [], thresholds = DEFAULT_THRESHOLDS) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return { best: null, ranked: [] };
  }
  const ranked = candidates
    .map((candidate) => scoreFuzzyMatch(sourceTrack, candidate, thresholds))
    .sort((a, b) => b.confidence - a.confidence);
  return { best: ranked[0] || null, ranked: ranked.slice(0, 5) };
}
