// Keyword retrieval over index chunks: BM25 + a filename-match boost.

import type { Chunk, Index } from './index.ts';

export interface Hit {
  chunk: Chunk;
  score: number;
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'of', 'in', 'on', 'to', 'for',
  'is', 'are', 'was', 'were', 'be', 'been', 'it', 'its', 'i', 'you', 'your', 'we', 'us', 'our',
  'he', 'she', 'they', 'them', 'what', 'which', 'who', 'how', 'when', 'where', 'why', 'as',
  'at', 'by', 'from', 'with', 'about', 'into', 'over', 'under', 'up', 'out', 'off', 'do',
  'does', 'did', 'will', 'would', 'could', 'should', 'may', 'might', 'must', 'can', 'not',
  'no', 'so', 'than', 'that', 'this', 'these', 'those', 'there', 'here', 'all', 'any',
  'both', 'each', 'few', 'more', 'most', 'other', 'some', 'such', 'only', 'own', 'same',
]);

function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

const K = 1.5;
const B = 0.75;

export function retrieve(index: Index, query: string, topN = 8, maxPerDoc = 3): Hit[] {
  const qTokens = tokenize(query);
  if (qTokens.length === 0 || index.chunks.length === 0) return [];

  const N = index.chunks.length;

  // Document frequency: how many chunks contain each token.
  const df = new Map<string, number>();
  for (const c of index.chunks) {
    const toks = new Set(tokenize(c.text));
    for (const t of toks) df.set(t, (df.get(t) ?? 0) + 1);
  }

  const scored = index.chunks.map((c) => {
    let score = 0;
    const cToks = new Map<string, number>();
    for (const t of tokenize(c.text)) cToks.set(t, (cToks.get(t) ?? 0) + 1);
    const cLen = c.words;

    for (const t of new Set(qTokens)) {
      const tf = cToks.get(t) ?? 0;
      if (tf === 0) continue;
      const idf = Math.log((1 + N) / (1 + (df.get(t) ?? 0))) + 1;
      const bm25 = (tf * (K + 1)) / (tf + K * (1 - B + (B * cLen) / N));
      score += bm25;
    }

    // Filename boost: query tokens (len >= 3) appearing in the file path.
    const pathLower = c.path.toLowerCase();
    for (const t of new Set(qTokens)) {
      if (t.length >= 3 && pathLower.includes(t)) score += 3;
    }

    return score;
  });

  // Only chunks with a positive score (a matched token) are candidates.
  const ranked = scored
    .map((s, i) => ({ chunk: index.chunks[i], score: s }))
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score);

  const perDoc = new Map<string, number>();
  const out: Hit[] = [];
  for (const h of ranked) {
    const c = perDoc.get(h.chunk.path) ?? 0;
    if (c >= maxPerDoc) continue;
    perDoc.set(h.chunk.path, c + 1);
    out.push(h);
    if (out.length >= topN) break;
  }
  return out;
}
