// Extract plain text from .txt / .htm / .html files in the notes directory.
// Zero dependencies — only Node built-ins.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export interface Doc {
  path: string; // relative to the notes dir
  text: string;
  hash: string; // sha256 of the extracted text
}

export interface Skip {
  path: string; // relative to the notes dir
  reason: string;
}

export interface ExtractResult {
  docs: Doc[];
  skipped: Skip[];
  webAssetFiles: number;
}

const SUPPORTED = new Set(['.txt', '.htm', '.html']);

// Deferred to v2 (no in-sandbox extractor yet).
const V2_EXT = new Set(['.pdf', '.odt', '.odg', '.doc', '.docx', '.xlsx']);

// Anything else we know not to parse.
const SKIP_EXT = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.bmp',
  '.svg',
  '.swf',
  '.mov',
  '.mp4',
  '.avi',
  '.wav',
  '.mp3',
  '.flac',
  '.js',
  '.css',
  '.json',
  '.zip',
  '.tar',
  '.gz',
  '.7z',
]);

const MAX_SIZE = 5 * 1024 * 1024; // 5 MiB

function extension(p: string): string {
  const i = p.lastIndexOf('.');
  if (i < 0 || i === p.length - 1) return '';
  return p.slice(i).toLowerCase();
}

function sha256(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

function decodeHtml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

function stripHtml(raw: string): string {
  let s = raw;
  // Drop script and style blocks first (they contain non-content code).
  s = s.replace(/<\/?script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  s = s.replace(/<\/?style\b[^>]*>[\s\S]*?<\/style>/gi, '');
  // Drop HTML comments.
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  // Strip all remaining tags.
  s = s.replace(/<[^>]*>/g, ' ');
  // Decode entities.
  s = decodeHtml(s);
  // Normalize whitespace.
  s = s.replace(/[ \t]+/g, ' ');
  s = s.replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

// Read a file as UTF-8; fall back to latin1 if the UTF-8 decode produced
// replacement characters (i.e. it was actually latin-1 encoded).
function readText(path: string): string {
  const asUtf8 = readFileSync(path, 'utf8');
  if (!asUtf8.includes('\uFFFD')) return asUtf8;
  const raw = readFileSync(path);
  return new TextDecoder('latin1').decode(raw);
}

function countFiles(dir: string): number {
  let n = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const child = join(dir, e.name);
    if (e.isDirectory()) n += countFiles(child);
    else n += 1;
  }
  return n;
}

export function extractNotes(root: string): ExtractResult {
  const docs: Doc[] = [];
  const skipped: Skip[] = [];
  let webAssetFiles = 0;
  const seen = new Map<string, string>(); // hash -> first path

  function walk(dir: string, rel: string): void {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      skipped.push({ path: rel, reason: 'unreadable directory' });
      return;
    }
    for (const e of entries) {
      const child = join(dir, e.name);
      const relPath = rel ? join(rel, e.name) : e.name;

      if (e.isDirectory()) {
        if (/_files$/.test(e.name)) {
          // Webpage asset dirs: count, do not extract.
          webAssetFiles += countFiles(child);
          continue;
        }
        walk(child, relPath);
        continue;
      }

      // Hidden files: skip silently-ish.
      if (e.name.startsWith('.')) {
        skipped.push({ path: relPath, reason: 'hidden file' });
        continue;
      }

      const ext = extension(e.name);
      if (!SUPPORTED.has(ext)) {
        if (V2_EXT.has(ext)) {
          skipped.push({ path: relPath, reason: 'unsupported format (deferred to v2)' });
        } else if (SKIP_EXT.has(ext)) {
          skipped.push({ path: relPath, reason: 'unsupported format' });
        } else {
          skipped.push({ path: relPath, reason: 'unsupported format' });
        }
        continue;
      }

      try {
        const st = statSync(child);
        if (st.size > MAX_SIZE) {
          skipped.push({ path: relPath, reason: `too large (${st.size} bytes)` });
          continue;
        }
        const text = ext === '.txt' ? readText(child) : stripHtml(readText(child));
        if (text.trim() === '') {
          skipped.push({ path: relPath, reason: 'empty or unreadable' });
          continue;
        }
        const hash = sha256(text);
        if (seen.has(hash)) {
          skipped.push({ path: relPath, reason: `duplicate of ${seen.get(hash)}` });
          continue;
        }
        seen.set(hash, relPath);
        docs.push({ path: relPath, text, hash });
      } catch {
        skipped.push({ path: relPath, reason: 'empty or unreadable' });
      }
    }
  }

  walk(root, '');
  return { docs, skipped, webAssetFiles };
}
