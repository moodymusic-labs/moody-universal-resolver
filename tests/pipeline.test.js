import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  DEDUPE_MODE,
  InMemoryResolver,
  MATCH_STATUS,
  MoodySdkResolver,
  MumrEngine,
  PortableFileAdapter,
} from '../src/index.js';

test('MumrEngine end-to-end 8-stage pipeline preserves order, deduplicates CANONICAL_ID, and flags unmatched', async () => {
  const csv = fs.readFileSync(new URL('./fixtures/sample_exportify.csv', import.meta.url), 'utf8');
  const resolver = new InMemoryResolver([
    {
      canonicalTrackId: 'moody_101',
      title: 'Apna Bana Le',
      artists: ['Arijit Singh', 'Sachin-Jigar'],
      album: 'Bhediya',
      durationMs: 261000,
      isrc: 'INS182200123',
      explicit: false,
    },
    {
      canonicalTrackId: 'moody_202',
      title: 'Kesariya',
      artists: ['Pritam', 'Arijit Singh'],
      album: 'Brahmastra',
      durationMs: 268000,
      isrc: 'INS182200777',
      explicit: false,
    },
  ]);

  const progress = [];
  const engine = new MumrEngine({
    ingestAdapters: [new PortableFileAdapter()],
    catalogResolver: resolver,
    dedupeMode: DEDUPE_MODE.CANONICAL_ID,
    debug: true,
  });

  const report = await engine.migratePlaylist({
    source: 'file',
    input: { content: csv, filename: 'sample_exportify.csv' },
    dryRun: true,
    onProgress: (p) => progress.push(p.done),
  });

  assert.deepEqual(progress, [1, 2, 3, 4]);
  assert.equal(report.stats.total, 4);
  assert.equal(report.stats.duplicatesRemoved, 1);
  assert.equal(report.stats.finalCount, 3);
  assert.equal(report.items[0].canonicalTrackId, 'moody_101');
  assert.equal(report.items[0].status, MATCH_STATUS.MATCHED);
  assert.equal(report.items[0].position, 0);
  // Remix with differing ISRC must NOT silently auto-match original Kesariya
  assert.notEqual(report.items[1].status, MATCH_STATUS.MATCHED);
  // Unmatched row stays honest UNMATCHED (zero scraper fallback)
  assert.equal(report.items[2].status, MATCH_STATUS.UNMATCHED);
  assert.equal(report.duplicates[0].originalIndex, 2);
});

test('MoodySdkResolver sends clean X-Moody-Api-Key and never reads internal provider IDs', async () => {
  const seen = [];
  const resolver = new MoodySdkResolver({
    baseUrl: 'https://api.moodymusic.xyz/api/v1',
    apiKey: 'mmd_test_123',
    fetch: async (url, init) => {
      seen.push({ url, headers: init.headers });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          songs: [
            { id: 'trk_clean_1', title: 'Apna Bana Le', artist: 'Arijit Singh', duration_sec: 261 },
          ],
        }),
      };
    },
  });

  const hits = await resolver.searchCandidates({ coreTitle: 'Apna Bana Le', artists: ['Arijit Singh'] });
  assert.equal(seen[0].headers['X-Moody-Api-Key'], 'mmd_test_123');
  assert.equal(hits[0].sourceId, 'trk_clean_1');
});

test('NEEDS_REVIEW item never shadows a later confirmed MATCHED duplicate, and Song | Live preserves live qualifier', async () => {
  const resolver = new InMemoryResolver([
    {
      canonicalTrackId: 'moody_exact',
      title: 'Apna Bana Le',
      artists: ['Arijit Singh'],
      durationMs: 261000,
      isrc: 'INS182200123',
      explicit: false,
    },
  ]);
  const engine = new MumrEngine({
    ingestAdapters: [
      {
        name: 'custom',
        async fetchPlaylist() {
          return {
            sourceProvider: 'youtube',
            title: 'Edge Cases',
            tracks: [
              // Flagged ISRC (wrong explicit) -> NEEDS_REVIEW (canonicalTrackId must stay null)
              { title: 'Apna Bana Le', artists: ['Arijit Singh'], durationMs: 261000, isrc: 'INS182200123', explicit: true, expiresAt: '2027-01-20T00:00:00.000Z' },
              // Confirmed MATCHED hit later in playlist -> must NOT be dropped!
              { title: 'Apna Bana Le', artists: ['Arijit Singh'], durationMs: 261000, isrc: 'INS182200123', explicit: false },
              // Qualifier after pipe must be preserved
              { title: 'Kesariya | Live', artists: ['Arijit Singh'] },
            ],
          };
        },
      },
    ],
    catalogResolver: resolver,
    dedupeMode: DEDUPE_MODE.CANONICAL_ID,
  });

  const report = await engine.migratePlaylist({ source: 'custom', input: 'x' });
  assert.equal(report.items[0].status, MATCH_STATUS.NEEDS_REVIEW);
  assert.equal(report.items[0].canonicalTrackId, null);
  assert.equal(report.items[0].expiresAt, '2027-01-20T00:00:00.000Z');
  assert.equal(report.items[1].status, MATCH_STATUS.MATCHED);
  assert.equal(report.items[1].canonicalTrackId, 'moody_exact');
  assert.equal(report.stats.duplicatesRemoved, 0);
  assert.ok(report.items[2].normalized.qualifiers.includes('live'));
});
