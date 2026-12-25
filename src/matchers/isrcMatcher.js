import { DEFAULT_THRESHOLDS, MATCH_METHOD, MATCH_STATUS } from '../core/types.js';
import { normalizeIsrc } from '../normalizers/isrc.js';

export function detectQualifierConflict(sourceTrack, candidateTrack) {
  const srcQuals = new Set(Array.isArray(sourceTrack?.qualifiers) ? sourceTrack.qualifiers : []);
  const candQuals = new Set(Array.isArray(candidateTrack?.qualifiers) ? candidateTrack.qualifiers : []);
  const conflicts = [];

  // Explicit vs. Clean direct conflict
  if (
    (sourceTrack?.explicit === true && candidateTrack?.explicit === false) ||
    (sourceTrack?.explicit === false && candidateTrack?.explicit === true) ||
    (srcQuals.has('explicit') && candQuals.has('clean')) ||
    (srcQuals.has('clean') && candQuals.has('explicit'))
  ) {
    conflicts.push('explicit_vs_clean');
  }

  // Distinct edition modifiers must match symmetrically
  const strictQualifiers = [
    'remix',
    'slowed',
    'reverb',
    'lofi',
    'sped_up',
    'acoustic',
    'live',
    'instrumental',
    'unplugged',
    'reprise',
    'radio_edit',
    'extended',
    'cover',
    'female_version',
    'male_version',
    'remastered',
  ];
  for (const q of strictQualifiers) {
    if (srcQuals.has(q) !== candQuals.has(q)) {
      conflicts.push(`qualifier_mismatch:${q}`);
    }
  }
  return conflicts;
}

export function matchByIsrc(sourceTrack, candidates = [], thresholds = DEFAULT_THRESHOLDS) {
  const sourceIsrc = normalizeIsrc(sourceTrack?.isrc);
  if (!sourceIsrc || !Array.isArray(candidates) || candidates.length === 0) return null;

  const isrcHits = candidates.filter((c) => normalizeIsrc(c?.isrc) === sourceIsrc);
  if (isrcHits.length === 0) return null;

  const tolMs = thresholds?.isrcDurationTolMs ?? DEFAULT_THRESHOLDS.isrcDurationTolMs;
  const evaluated = isrcHits.map((candidate) => {
    const durationDeltaMs =
      sourceTrack.durationMs != null && candidate.durationMs != null
        ? Math.abs(sourceTrack.durationMs - candidate.durationMs)
        : null;
    const conflicts = detectQualifierConflict(sourceTrack, candidate);
    const durationFlag = durationDeltaMs !== null && durationDeltaMs > tolMs;
    const hasConflict = conflicts.length > 0 || durationFlag;
    return {
      candidate,
      durationDeltaMs,
      conflicts,
      durationFlag,
      hasConflict,
      confidence: hasConflict ? 0.78 : 1.0,
      status: hasConflict ? MATCH_STATUS.NEEDS_REVIEW : MATCH_STATUS.MATCHED,
      matchMethod: hasConflict ? MATCH_METHOD.ISRC_SANITY_FLAG : MATCH_METHOD.EXACT_ISRC,
    };
  });

  evaluated.sort((a, b) => {
    if (a.hasConflict !== b.hasConflict) return a.hasConflict ? 1 : -1;
    return (a.durationDeltaMs ?? Number.POSITIVE_INFINITY) - (b.durationDeltaMs ?? Number.POSITIVE_INFINITY);
  });

  return evaluated[0];
}
