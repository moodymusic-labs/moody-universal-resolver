import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  AppleMusicAdapter,
  CircuitBreaker,
  PortableFileAdapter,
  PublicMetadataEnricher,
  PublicUrlAdapter,
  SpotifyAdapter,
  YouTubeDataAdapter,
  normalizeTrack,
  parseAppleXmlPlistSafe,
} from '../src/index.js';

test('SpotifyAdapter uses Feb 2026 /items endpoint, parses item??track, skips local, handles missing ISRC', async () => {
  const urls = [];
  const adapter = new SpotifyAdapter({
    accessToken: 'sp_tok',
    fetch: async (url) => {
      urls.push(url);
      if (url.includes('/items')) {
        return {
          ok: true,
          status: 200,
          headers: new Map(),
          json: async () => ({
            items: [
              { item: { id: 's1', type: 'track', name: 'Song 2026', artists: [{ name: 'A' }], album: { name: 'Alb' }, duration_ms: 200000 } },
              { track: { id: 's2', type: 'track', name: 'Legacy Song', artists: [{ name: 'B' }], duration_ms: 180000, external_ids: { isrc: 'USRC17607839' } } },
              { is_local: true, item: { id: null, type: 'track', name: 'Local MP3', uri: 'spotify:local:x' } },
            ],
            next: null,
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        headers: new Map(),
        json: async () => ({ id: 'pl123456789012345', name: 'My Mix' }),
      };
    },
  });

  const pl = await adapter.fetchPlaylist('https://open.spotify.com/playlist/pl123456789012345');
  assert.ok(urls[1].includes('/v1/playlists/pl123456789012345/items'));
  assert.equal(pl.tracks.length, 2);
  assert.equal(pl.tracks[0].isrc, null);
  assert.equal(pl.tracks[1].isrc, 'USRC17607839');
  assert.equal(pl.diagnostics.skippedLocal, 1);
});

test('YouTubeDataAdapter batches videos.list (2 units/50), parses ISO 8601 duration, stamps 30d TTL', async () => {
  const adapter = new YouTubeDataAdapter({
    apiKey: 'yt_key',
    fetch: async (url) => {
      if (url.includes('/playlists?')) {
        return { ok: true, status: 200, json: async () => ({ items: [{ snippet: { title: 'YT Mix' } }] }) };
      }
      if (url.includes('/playlistItems')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              { snippet: { title: 'Kesariya (Official Video) | Arijit Singh' }, contentDetails: { videoId: 'vid1' } },
              { snippet: { title: 'Private video' }, contentDetails: { videoId: 'vid2' } },
            ],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [{ id: 'vid1', contentDetails: { duration: 'PT4M28S' } }] }),
      };
    },
  });

  const pl = await adapter.fetchPlaylist('https://music.youtube.com/playlist?list=PL12345678901234');
  assert.equal(pl.tracks.length, 1);
  assert.equal(pl.tracks[0].durationMs, 268000);
  assert.equal(pl.tracks[0].isrc, null);
  assert.equal(pl.diagnostics.skippedPrivate, 1);
  assert.ok(pl.expiresAt);
});

test('AppleMusicAdapter reads catalog ISRC and durationInMillis', async () => {
  const adapter = new AppleMusicAdapter({
    developerToken: 'es256_dev',
    musicUserToken: 'mut_user',
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: [
          {
            id: 'lib1',
            relationships: {
              catalog: {
                data: [
                  {
                    id: 'cat1',
                    attributes: {
                      name: 'Apna Bana Le',
                      artistName: 'Arijit Singh',
                      albumName: 'Bhediya',
                      durationInMillis: 261000,
                      isrc: 'INS182200123',
                      contentRating: 'clean',
                    },
                  },
                ],
              },
            },
          },
        ],
      }),
    }),
  });

  const pl = await adapter.fetchPlaylist('p.LibraryId123');
  assert.equal(pl.tracks[0].isrc, 'INS182200123');
  assert.equal(pl.tracks[0].durationMs, 261000);
  assert.equal(pl.tracks[0].explicit, false);
});

test('PortableFileAdapter parses Exportify BOM/semicolons, M3U8, and blocks XML XXE', async () => {
  const adapter = new PortableFileAdapter();
  const csv = fs.readFileSync(new URL('./fixtures/sample_exportify.csv', import.meta.url), 'utf8');
  const parsedCsv = await adapter.fetchPlaylist({ content: csv, filename: 'sample_exportify.csv' });
  assert.equal(parsedCsv.tracks.length, 4);
  assert.equal(parsedCsv.tracks[0].isrc, 'IN-S18-22-00123');

  const m3u = fs.readFileSync(new URL('./fixtures/sample_playlist.m3u8', import.meta.url), 'utf8');
  const parsedM3u = await adapter.fetchPlaylist({ content: m3u, filename: 'sample_playlist.m3u8' });
  assert.equal(parsedM3u.tracks.length, 2);
  assert.equal(parsedM3u.tracks[0].durationSec, 261);
  assert.equal(parsedM3u.tracks[1].durationSec, null);

  assert.throws(
    () => parseAppleXmlPlistSafe('<?xml version="1.0"?><!DOCTYPE plist [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><plist/>'),
    (err) => err.code === 'XML_XXE_BLOCKED'
  );
});

test('PublicUrlAdapter, PublicMetadataEnricher, and CircuitBreaker work cleanly', async () => {
  const urlAdapter = new PublicUrlAdapter({
    linkPreviewer: async () => ({
      title: 'Apna Bana Le',
      description: 'Single by Arijit Singh',
      siteName: 'Spotify',
      image: 'https://example.com/art.jpg',
    }),
  });
  const pl = await urlAdapter.fetchPlaylist('https://open.spotify.com/track/abc123');
  assert.equal(pl.sourceProvider, 'spotify');
  assert.equal(pl.tracks[0].title, 'Apna Bana Le');

  await assert.rejects(
    () => urlAdapter.fetchPlaylist('http://169.254.169.254/latest/meta-data/'),
    (err) => err.code === 'PRIVATE_HOST_BLOCKED'
  );

  const enricher = new PublicMetadataEnricher({
    enableMusicBrainz: true,
    enableDeezer: false,
    enableItunes: false,
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ recordings: [{ isrcs: ['INS182200123'], length: 261000 }] }),
    }),
  });
  const enriched = await enricher.enrichTrack(normalizeTrack({ title: 'Apna Bana Le', artists: ['Arijit Singh'] }));
  assert.equal(enriched.enrichedBy, 'musicbrainz');
  assert.equal(enriched.track.isrc, 'INS182200123');

  let clock = 1000;
  const breaker = new CircuitBreaker({ failureThreshold: 2, cooldownMs: 5000, now: () => clock });
  breaker.recordFailure();
  assert.equal(breaker.isOpen(), false);
  breaker.recordFailure();
  assert.equal(breaker.isOpen(), true);
  clock = 7000;
  assert.equal(breaker.isOpen(), false);
});

test('Codex review security regressions: off-origin pagination, lookalike hosts, private HTTPS, YT header key, Apple DTD, HLS', async () => {
  // 1. Spotify rejects off-origin pagination URLs before sending Bearer token
  const sp = new SpotifyAdapter({
    accessToken: 'sp_secret',
    fetch: async (url) => {
      if (url.includes('/items')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [], next: 'https://evil.example/v1/playlists/steal' }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ id: 'pl123456789012345', name: 'Safe' }) };
    },
  });
  await assert.rejects(
    () => sp.fetchPlaylist('pl123456789012345'),
    (err) => err.code === 'CROSS_ORIGIN_PAGINATION_BLOCKED'
  );

  // 2. YouTube sends API key via x-goog-api-key header, never in URL query string
  const ytCalls = [];
  const yt = new YouTubeDataAdapter({
    apiKey: 'yt_header_key',
    fetch: async (url, init) => {
      ytCalls.push({ url, headers: init.headers });
      if (url.includes('/playlists?')) return { ok: true, status: 200, json: async () => ({ items: [] }) };
      return { ok: true, status: 200, json: async () => ({ items: [] }) };
    },
  });
  await yt.fetchPlaylist('PL12345678901234');
  assert.equal(ytCalls[0].url.includes('key='), false);
  assert.equal(ytCalls[0].headers['x-goog-api-key'], 'yt_header_key');

  // 3. Lookalike host must NOT be classified as spotify, and HTTPS private IP is blocked
  const urlAdapter = new PublicUrlAdapter({
    linkPreviewer: async () => ({ title: 'Track', siteName: 'Other' }),
  });
  const lookalike = await urlAdapter.fetchPlaylist('https://evil-spotify.com/track/123');
  assert.equal(lookalike.sourceProvider, 'web_url');
  await assert.rejects(
    () => urlAdapter.fetchPlaylist('https://169.254.169.254/latest/meta-data/'),
    (err) => err.code === 'PRIVATE_HOST_BLOCKED'
  );

  // 4. Standard Apple DTD is permitted while ENTITY declarations remain blocked
  const validPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>1</key><dict><key>Name</key><string>Apna Bana Le</string><key>Artist</key><string>Arijit Singh</string><key>Total Time</key><integer>261000</integer></dict></dict></plist>`;
  const parsed = parseAppleXmlPlistSafe(validPlist);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].Name, 'Apna Bana Le');

  // 5. HLS segment manifest is rejected on M3U8 track import
  const fileAdapter = new PortableFileAdapter();
  await assert.rejects(
    () => fileAdapter.fetchPlaylist({ content: '#EXTM3U\n#EXT-X-TARGETDURATION:6\nseg1.ts', filename: 'live.m3u8' }),
    (err) => err.code === 'HLS_MANIFEST_UNSUPPORTED'
  );
});
