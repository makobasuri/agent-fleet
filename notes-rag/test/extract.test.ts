// Unit tests for src/extract.ts (node:test, zero dependencies).

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { extractNotes } from '../src/extract.ts';

function makeDir(): string {
  return mkdtempSync('/tmp/opencode/extract-test-');
}

function write(dir: string, rel: string, content: string): void {
  const p = join(dir, rel);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, content);
}

test('extracts .txt and strips HTML from .htm/.html', () => {
  const dir = makeDir();
  try {
    write(dir, 'a.txt', 'hello world\nsecond line');
    write(dir, 'b.htm',
      '<html><head><script>document.write("secret");</script><style>p{color:red}</style></head>' +
      '<body><h1>Title</h1><p>line one &amp; line two</p></body></html>');
    const { docs, skipped } = extractNotes(dir);
    assert.equal(docs.length, 2);
    const a = docs.find((d) => d.path === 'a.txt')!;
    assert.equal(a.text, 'hello world\nsecond line');
    const b = docs.find((d) => d.path === 'b.htm')!;
    assert.ok(b.text.includes('Title'));
    assert.ok(b.text.includes('line one & line two'));
    assert.ok(!b.text.includes('document.write'));
    assert.ok(!b.text.includes('color:red'));
    assert.equal(skipped.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('dedupes by text hash, keeps the first path', () => {
  const dir = makeDir();
  try {
    write(dir, 'a.txt', 'same content');
    write(dir, 'b.txt', 'same content');
    const { docs, skipped } = extractNotes(dir);
    assert.equal(docs.length, 1);
    assert.equal(docs[0].path, 'a.txt');
    assert.equal(skipped.length, 1);
    assert.equal(skipped[0].reason, 'duplicate of a.txt');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('counts *_files dirs as web assets and does not extract them', () => {
  const dir = makeDir();
  try {
    write(dir, 'page.htm', '<p>content</p>');
    write(dir, 'page_files/img1.jpg', 'x');
    write(dir, 'page_files/style.css', 'x');
    const { docs, skipped, webAssetFiles } = extractNotes(dir);
    assert.equal(docs.length, 1);
    assert.equal(webAssetFiles, 2);
    assert.equal(skipped.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('skips hidden, empty, and unsupported files with reasons', () => {
  const dir = makeDir();
  try {
    write(dir, '.hidden.txt', 'secret');
    write(dir, 'empty.txt', '');
    write(dir, 'doc.pdf', 'whatever');
    write(dir, 'pic.jpg', 'whatever');
    const { docs, skipped } = extractNotes(dir);
    assert.equal(docs.length, 0);
    const reasons = new Map(skipped.map((s) => [s.path, s.reason]));
    assert.equal(reasons.get('.hidden.txt'), 'hidden file');
    assert.equal(reasons.get('empty.txt'), 'empty or unreadable');
    assert.equal(reasons.get('doc.pdf'), 'unsupported format (deferred to v2)');
    assert.equal(reasons.get('pic.jpg'), 'unsupported format');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('skips files larger than 5 MiB', () => {
  const dir = makeDir();
  try {
    write(dir, 'big.txt', 'a'.repeat(5 * 1024 * 1024 + 1));
    const { docs, skipped } = extractNotes(dir);
    assert.equal(docs.length, 0);
    assert.equal(skipped.length, 1);
    assert.match(skipped[0].reason, /^too large \(\d+ bytes\)$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
