import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MATCH_METHOD,
  MATCH_STATUS,
  matchByFuzzy,
  matchByIsrc,
  normalizeTrack,
} from '../src/index.js';

test('matchByIsrc auto-matches clean ISO 3901 hits and flags duration/explicit conflicts', () => {
  const src = normalizeTrack({
    title: 'Apna Bana Le',
    artists: ['Arijit Singh'],
    durationMs: 261000,
    isrc: 'IN-S18-22-00123',
    explicit: false,
  });

  const cleanHit = normalizeTrack({
    title: 'Apna Bana Le',
    artists: ['Arijit Singh', 'Sachin-Jigar'],
    durationMs: 262000,
    isrc: 'INS182200123',
    explicit: false,
  });
  const matched = matchByIsrc(src, [cleanHit]);
  assert.equal(matched.status, MATCH_STATUS.MATCHED);
  assert.equal(matched.matchMethod, MATCH_METHOD.EXACT_ISRC);
  assert.equal(matched.confidence, 1.0);

  const badDuration = normalizeTrack({ ...cleanHit, durationMs: 279000 });
  const flaggedDur = matchByIsrc(src, [badDuration]);
  assert.equal(flaggedDur.status, MATCH_STATUS.NEEDS_REVIEW);
  assert.equal(flaggedDur.matchMethod, MATCH_METHOD.ISRC_SANITY_FLAG);

  const badExplicit = normalizeTrack({ ...cleanHit, explicit: true });
  const flaggedExp = matchByIsrc(src, [badExplicit]);
  assert.equal(flaggedExp.status, MATCH_STATUS.NEEDS_REVIEW);
  assert.ok(flaggedExp.conflicts.includes('explicit_vs_clean'));
});

test('matchByFuzzy matches Hinglish spelling variance and refuses silent remix merges', () => {
  const orig = normalizeTrack({
    title: 'Apna Bana Le',
    artists: ['Arijit Singh'],
    album: 'Bhediya',
    durationMs: 261000,
  });

  const hinglishQuery = normalizeTrack({
    title: 'Apna Bna Le',
    artists: ['Arijit Singh'],
    album: 'Bhediya',
    durationMs: 261500,
  });
  const res = matchByFuzzy(hinglishQuery, [orig]);
  assert.equal(res.best.status, MATCH_STATUS.MATCHED);
  assert.equal(res.best.matchMethod, MATCH_METHOD.FUZZY_HIGH);
  assert.ok(res.best.confidence >= 0.86);

  const remixQuery = normalizeTrack({
    title: 'Apna Bana Le (Slowed + Reverb)',
    artists: ['Arijit Singh'],
    album: 'Bhediya',
    durationMs: 261000,
  });
  const remixRes = matchByFuzzy(remixQuery, [orig]);
  assert.notEqual(remixRes.best.status, MATCH_STATUS.MATCHED);
  assert.ok(remixRes.best.conflicts.includes('qualifier_mismatch:slowed'));
});
