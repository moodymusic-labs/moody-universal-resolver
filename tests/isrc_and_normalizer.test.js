import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatIsrc,
  isValidIsrc,
  normalizeIsrc,
  normalizeTrack,
  parseDurationMs,
  parseTitleAndArtists,
} from '../src/index.js';

test('ISO 3901 ISRC normalization handles hyphens and rejects invalid strings', () => {
  assert.equal(normalizeIsrc('US-RC1-76-07839'), 'USRC17607839');
  assert.equal(normalizeIsrc('in-s18-22-00123'), 'INS182200123');
  assert.equal(formatIsrc('INS182200123'), 'IN-S18-22-00123');
  assert.equal(isValidIsrc('IN-S18-22-00123'), true);
  assert.equal(normalizeIsrc('BAD-ISRC'), null);
  assert.equal(normalizeIsrc('12-ABC-22-00123'), null); // country must be 2 letters
  assert.equal(normalizeIsrc('US*RC1*76*07839'), null); // illegal separator must fail
});

test('YouTube noise stripping removes upload tags while preserving edition qualifiers', () => {
  const clean = parseTitleAndArtists('Kesariya (Official Video) | Arijit Singh ft. Pritam | T-Series');
  assert.equal(clean.coreTitle, 'Kesariya');
  assert.deepEqual(clean.artists, ['Arijit Singh', 'Pritam']);
  assert.deepEqual(clean.qualifiers, []);

  const slowed = parseTitleAndArtists('Kesariya (Slowed + Reverb) [Official Lyric Video]', [], {
    channelTitle: 'Arijit Singh - Topic',
  });
  assert.equal(slowed.isTopicChannel, true);
  assert.deepEqual(slowed.artists, ['Arijit Singh']);
  assert.ok(slowed.qualifiers.includes('slowed'));
  assert.ok(slowed.qualifiers.includes('reverb'));

  const remix = parseTitleAndArtists('Kesariya (Remix) (From "Brahmastra")');
  assert.ok(remix.qualifiers.includes('remix'));
  assert.equal(remix.coreTitle.toLowerCase().includes('brahmastra'), false);
});

test('parseDurationMs supports ISO 8601, mm:ss, seconds, and milliseconds', () => {
  assert.equal(parseDurationMs('PT4M13S'), 253000);
  assert.equal(parseDurationMs('PT1H2M10S'), 3730000);
  assert.equal(parseDurationMs('4:21'), 261000);
  assert.equal(parseDurationMs(261, { unit: 'auto' }), 261000);
  assert.equal(parseDurationMs(261000, { unit: 'auto' }), 261000);
  assert.equal(parseDurationMs(-1), null);
});

test('normalizeTrack produces Hinglish foldedTitle and keeps missing fields null', () => {
  const norm = normalizeTrack({ title: 'Apna Bna Le', artists: 'Arijit Singh' });
  assert.equal(norm.foldedTitle, 'apna bana le');
  assert.equal(norm.isrc, null);
  assert.equal(norm.album, null);
  assert.equal(norm.durationMs, null);
  assert.equal(norm.explicit, null);
});
