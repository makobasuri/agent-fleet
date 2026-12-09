// Unit tests for src/index.ts (node:test, zero dependencies).

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildIndex, chunkText, loadIndex, writeIndex } from '../src/index.ts';

function words(n: number): string {
  return Array.from({ length: n }, (_, i) => `w${i}`).join(' ');
}

test('chunkText: ~350-word chunks for a long single paragraph', () => {
  const chunks = chunkText(words(1000));
  assert.deepEqual(chunks.map((c) => c.split(/\s+/).length), [350, 350, 300]);
});

test('chunkText: short text stays one chunk; empty text yields none', () => {
  assert.deepEqual(chunkText('a b c'), ['a b c']);
  assert.deepEqual(chunkText(''), []);
  assert.deepEqual(chunkText('   \n  '), []);
});

test('chunkText: never exceeds 800 words and preserves all words', () => {
  const text = 'para one one two\n\npara two three four\n\npara three';
  const chunks = chunkText(text);
  for (const c of chunks) {
    assert.ok(c.split(/\s+/).length <= 800);
  }
  const all = chunks.join(' ').split(/\s+/).filter(Boolean);
  assert.deepEqual(all, ['para', 'one', 'one', 'two', 'para', 'two', 'three', 'four', 'para', 'three']);
});

test('buildIndex: stats and chunking over a temp dir', () => {
  const dir = mkdtempSync('/tmp/opencode/index-test-');
  try {
    writeFileSync(join(dir, 'a.txt'), words(1000));
    writeFileSync(join(dir, 'b.txt'), 'short note');
    writeFileSync(join(dir, 'c.txt'), 'short note'); // duplicate
    const idx = buildIndex(dir);
    assert.equal(idx.version, 1);
    assert.equal(idx.stats.files_indexed, 2);
    assert.equal(idx.stats.chunks, 4); // 3 chunks from a.txt + 1 from b.txt
    assert.equal(idx.stats.duplicates_skipped, 1);
    assert.equal(idx.stats.other_skipped, 0);
    assert.equal(idx.stats.web_asset_files, 0);
    assert.ok(idx.chunks.every((c) => c.words > 0 && c.words <= 800));
    assert.ok(idx.chunks.every((c) => /^[0-9a-f]{12}#\d+$/.test(c.id)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('writeIndex / loadIndex round-trip, rejects bad versions', () => {
  const dir = mkdtempSync('/tmp/opencode/index-test-');
  try {
    const idx = buildIndex(dir);
    const out = join(dir, 'index.json');
    writeIndex(idx, out);
    const loaded = loadIndex(out);
    assert.equal(loaded.version, 1);
    assert.deepEqual(loaded.chunks, idx.chunks);
    assert.deepEqual(loaded.stats, idx.stats);
    writeFileSync(join(dir, 'bad.json'), JSON.stringify({ ...idx, version: 2 }));
    assert.throws(() => loadIndex(join(dir, 'bad.json')), /unsupported index version/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
