import { DEDUPE_MODE, MATCH_STATUS } from '../core/types.js';
import { deduplicateItems } from './deduplicator.js';

export function reconstructPlaylist({
  sourcePlaylist,
  resolvedItems,
  dedupeMode = DEDUPE_MODE.CANONICAL_ID,
  dryRun = false,
  diagnostics = {},
} = {}) {
  // Always keep items sorted by their exact original source order before deduplicating
  const ordered = [...(resolvedItems || [])].sort((a, b) => a.originalIndex - b.originalIndex);
  const { unique, removed } = deduplicateItems(ordered, dedupeMode);

  const items = unique.map((item, position) => ({
    position,
    ...item,
  }));

  const stats = {
    total: ordered.length,
    finalCount: items.length,
    matched: items.filter((i) => i.status === MATCH_STATUS.MATCHED).length,
    needsReview: items.filter((i) => i.status === MATCH_STATUS.NEEDS_REVIEW).length,
    unmatched: items.filter((i) => i.status === MATCH_STATUS.UNMATCHED).length,
    duplicatesRemoved: removed.length,
  };

  return {
    playlist: {
      title: sourcePlaylist?.title || 'Imported Playlist',
      description: sourcePlaylist?.description || '',
      sourceProvider: sourcePlaylist?.sourceProvider || 'unknown',
      sourcePlaylistId: sourcePlaylist?.sourcePlaylistId || null,
      owner: sourcePlaylist?.owner || null,
      expiresAt: sourcePlaylist?.expiresAt || null,
    },
    dedupeMode,
    dryRun: Boolean(dryRun),
    items,
    duplicates: removed,
    stats,
    diagnostics,
  };
}
