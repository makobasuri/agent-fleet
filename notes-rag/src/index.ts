// Build and persist the on-disk index (JSON of chunks).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { extractNotes } from './extract.ts';

export interface Chunk {
  id: string;
  path: string;
  text: string;
  words: number;
}

export interface Index {
  version: number;
  built_at: string;
  notes_dir: string;
  stats: {
    files_indexed: number;
    chunks: number;
    duplicates_skipped: number;
    other_skipped: number;
    web_asset_files: number;
  };
  skipped: Array<{ path: string; reason: string }>;
  chunks: Chunk[];
}

const TARGET_WORDS = 350;
const MAX_WORDS = 800;

// Split a document into chunks of roughly TARGET_WORDS (never more than MAX_WORDS).
export function chunkText(text: string): string[] {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n/g, ' '))
    .filter((p) => p.trim() !== '');

  const chunks: string[] = [];
  let cur: string[] = [];
  let curWords = 0;

  const flush = () => {
    if (cur.length > 0) {
      chunks.push(cur.join(' '));
      cur = [];
      curWords = 0;
    }
  };

  for (const p of paragraphs) {
    for (const w of p.split(/\s+/).filter(Boolean)) {
      if (curWords + 1 > MAX_WORDS || curWords >= TARGET_WORDS) flush();
      cur.push(w);
      curWords += 1;
    }
  }
  flush();
  return chunks;
}

export function buildIndex(notesDir: string): Index {
  const { docs, skipped, webAssetFiles } = extractNotes(notesDir);
  const chunks: Chunk[] = [];

  for (const d of docs) {
    const texts = chunkText(d.text);
    texts.forEach((t, i) => {
      chunks.push({
        id: d.hash.slice(0, 12) + '#' + i,
        path: d.path,
        text: t,
        words: t.split(/\s+/).filter(Boolean).length,
      });
    });
  }

  const duplicates_skipped = skipped.filter((s) => s.reason.startsWith('duplicate of')).length;
  const other_skipped = skipped.length - duplicates_skipped;

  return {
    version: 1,
    built_at: new Date().toISOString(),
    notes_dir: resolve(notesDir),
    stats: {
      files_indexed: docs.length,
      chunks: chunks.length,
      duplicates_skipped,
      other_skipped,
      web_asset_files: webAssetFiles,
    },
    skipped,
    chunks,
  };
}

export function writeIndex(index: Index, outPath: string): void {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(index, null, 2));
}

export function loadIndex(path: string): Index {
  const raw = readFileSync(path, 'utf8');
  const index = JSON.parse(raw) as Index;
  if (index.version !== 1) {
    throw new Error(`unsupported index version: ${index.version}`);
  }
  return index;
}
