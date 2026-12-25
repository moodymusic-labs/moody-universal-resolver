import { BaseIngestAdapter } from '../baseAdapter.js';
import { MumrError } from '../../core/errors.js';
import { assertSafeHttpsUrl } from '../../security/safeParsers.js';

function isHostOrSubdomain(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}

function detectProviderFromHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  if (isHostOrSubdomain(host, 'spotify.com')) return 'spotify';
  if (host === 'music.apple.com') return 'apple_music';
  if (isHostOrSubdomain(host, 'youtube.com') || host === 'youtu.be') return 'youtube';
  if (isHostOrSubdomain(host, 'deezer.com')) return 'deezer';
  return 'web_url';
}

// Zero-key public URL metadata adapter using Open Graph / Twitter Card / JSON-LD tags.
// Accepts an optional injected MIT `linkpeek` preview() function for hardened SSRF/DNS-rebinding safety
// while keeping MUMR core zero-dependency and Node 18+ compatible.
export class PublicUrlAdapter extends BaseIngestAdapter {
  constructor({ linkPreviewer = null, allowLocalhostHttp = false } = {}) {
    super('public_url');
    this.linkPreviewer = linkPreviewer;
    this.allowLocalhostHttp = allowLocalhostHttp;
  }

  async fetchPlaylist(input) {
    const parsedUrl = assertSafeHttpsUrl(input, { allowLocalhostHttp: this.allowLocalhostHttp });
    if (typeof this.linkPreviewer !== 'function') {
      throw new MumrError(
        'PublicUrlAdapter requires an injected SSRF-safe linkPreviewer (e.g. MIT `linkpeek` preview function).',
        { code: 'LINK_PREVIEWER_REQUIRED', status: 501, provider: 'public_url' }
      );
    }

    const preview = await this.linkPreviewer(parsedUrl.toString());
    if (!preview?.title) {
      throw new MumrError('No readable metadata found at URL.', {
        code: 'URL_METADATA_EMPTY',
        status: 422,
        provider: 'public_url',
      });
    }

    const sourceProvider = detectProviderFromHost(parsedUrl.hostname);
    return {
      sourceProvider,
      sourcePlaylistId: null,
      title: String(preview.title).trim(),
      description: preview.description ? String(preview.description).trim() : '',
      owner: preview.siteName || null,
      tracks: [
        {
          originalIndex: 0,
          sourceProvider,
          sourceId: null,
          sourceUri: parsedUrl.toString(),
          title: String(preview.title).trim(),
          artists: [],
          album: null,
          durationMs: null,
          isrc: null,
          explicit: null,
        },
      ],
      diagnostics: { via: 'link_preview', image: preview.image || null },
    };
  }
}
