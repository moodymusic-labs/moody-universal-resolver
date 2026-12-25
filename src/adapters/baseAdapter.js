import { MumrError } from '../core/errors.js';

export class BaseIngestAdapter {
  constructor(name) {
    this.name = String(name || 'unknown').toLowerCase();
  }

  // eslint-disable-next-line no-unused-vars
  async fetchPlaylist(_input, _options = {}) {
    throw new MumrError(`${this.constructor.name}.fetchPlaylist() is not implemented.`, {
      code: 'ADAPTER_NOT_IMPLEMENTED',
      status: 501,
      provider: this.name,
    });
  }
}

export class BaseCatalogResolver {
  constructor(name) {
    this.name = String(name || 'unknown').toLowerCase();
  }

  // eslint-disable-next-line no-unused-vars
  async findByIsrc(_isrc) {
    return [];
  }

  // eslint-disable-next-line no-unused-vars
  async searchCandidates(_normalizedTrack, _options = {}) {
    return [];
  }
}
