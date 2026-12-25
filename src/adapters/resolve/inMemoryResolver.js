import { BaseCatalogResolver } from '../baseAdapter.js';
import { normalizeIsrc } from '../../normalizers/isrc.js';
import { normalizeTrack } from '../../normalizers/metadataNormalizer.js';

// Deterministic in-memory catalog resolver for offline dry-runs, CLI previews, and unit tests.
export class InMemoryResolver extends BaseCatalogResolver {
  constructor(catalogTracks = []) {
    super('in_memory');
    this.tracks = catalogTracks.map((t, idx) => ({
      ...normalizeTrack({ ...t, sourceProvider: 'moody', sourceId: t.canonicalTrackId || t.id || `trk_${idx}` }),
      canonicalTrackId: String(t.canonicalTrackId || t.id || `trk_${idx}`),
    }));
  }

  async findByIsrc(isrc) {
    const clean = normalizeIsrc(isrc);
    if (!clean) return [];
    return this.tracks.filter((t) => t.isrc === clean);
  }

  async searchCandidates() {
    return this.tracks;
  }
}
