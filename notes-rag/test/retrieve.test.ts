// Unit tests for src/retrieve.ts (node:test, zero dependencies).

import test from 'node:test';
import assert from 'node:assert/strict';
import { retrieve } from '../src/retrieve.ts';
import type { Index } from '../src/index.ts';

function makeIndex(chunks: Array<{ path: string; text: string }>): Index {
  return {
    version: 1,
    built_at: '2026-01-01T00:00:00.000Z',
    notes_dir: '/tmp',
    stats: {
      files_indexed: 0,
      chunks: chunks.length,
      duplicates_skipped: 0,
      other_skipped: 0,
      web_asset_files: 0,
    },
    skipped: [],
    chunks: chunks.map((c, i) => ({
      id: `c${i}`,
      path: c.path,
      text: c.text,
      words: c.text.split(/\s+/).filter(Boolean).length,
    })),
  };
}

test('ranks chunks by keyword match and drops zero-score chunks', () => {
  const idx = makeIndex([
    { path: 'a.txt', text: 'brown fox quick' },
    { path: 'b.txt', text: 'apple banana cherry' },
  ]);
  const hits = retrieve(idx, 'brown fox');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].chunk.path, 'a.txt');
  assert.ok(hits[0].score > 0);
});

test('returns nothing for no-match or stopword-only queries', () => {
  const idx = makeIndex([{ path: 'a.txt', text: 'brown fox quick' }]);
  assert.deepEqual(retrieve(idx, 'zzz qqq'), []);
  assert.deepEqual(retrieve(idx, 'the and of'), []);
});

test('respects topN and maxPerDoc', () => {
  const sameDoc = makeIndex(
    Array.from({ length: 5 }, () => ({ path: 'same.txt', text: 'alpha beta' })),
  );
  assert.equal(retrieve(sameDoc, 'alpha beta', 8, 3).length, 3);

  const manyDocs = makeIndex(
    Array.from({ length: 10 }, (_, i) => ({ path: `f${i}.txt`, text: 'alpha beta' })),
  );
  assert.equal(retrieve(manyDocs, 'alpha beta', 4, 3).length, 4);
});

test('filename boost can beat a pure text match', () => {
  const idx = makeIndex([
    { path: 'a.txt', text: 'brown quick' },      // text match on "brown" only
    { path: 'brown-fox.txt', text: 'quick' },    // both tokens in filename only
  ]);
  const hits = retrieve(idx, 'brown fox');
  assert.equal(hits[0].chunk.path, 'brown-fox.txt');
});
