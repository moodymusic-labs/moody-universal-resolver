import { DEDUPE_MODE } from '../core/types.js';

// Removes duplicate tracks while strictly preserving the FIRST occurrence's relative order.
export function deduplicateItems(items = [], mode = DEDUPE_MODE.CANONICAL_ID) {
  if (mode === DEDUPE_MODE.NONE) {
    return { unique: [...items], removed: [] };
  }

  const seen = new Set();
  const unique = [];
  const removed = [];

  for (const item of items) {
    let key = null;
    if (mode === DEDUPE_MODE.CANONICAL_ID) {
      key = item.status === 'MATCHED' && item.canonicalTrackId ? `cid:${item.canonicalTrackId}` : null;
    } else if (mode === DEDUPE_MODE.ISRC_OR_FINGERPRINT) {
      if (item.status === 'MATCHED' && item.canonicalTrackId) key = `cid:${item.canonicalTrackId}`;
      else if (item.matchMethod !== 'ISRC_SANITY_FLAG' && item.normalized?.isrc) key = `isrc:${item.normalized.isrc}`;
      else if (item.matchMethod !== 'ISRC_SANITY_FLAG' && item.normalized?.fingerprint) {
        key = `fp:${item.normalized.fingerprint}`;
      }
    }

    if (key && seen.has(key)) {
      removed.push({
        originalIndex: item.originalIndex,
        title: item.normalized?.title || '',
        reason: 'DUPLICATE',
        dedupeKey: key,
      });
      continue;
    }
    if (key) seen.add(key);
    unique.push(item);
  }

  return { unique, removed };
}
