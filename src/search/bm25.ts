import { tokenizeCode, type CodeChunk } from './chunk.js';

export interface ScoredChunk {
  readonly chunk: CodeChunk;
  readonly score: number;
}

export function searchBm25(chunks: readonly CodeChunk[], query: string, topK: number): ScoredChunk[] {
  if (chunks.length === 0) return [];
  const qTokens = tokenizeCode(query);
  if (qTokens.length === 0) return [];

  const docs = chunks.map((c) => tokenizeCode(`${c.file} ${c.symbol} ${c.text}`));
  const avgLen = docs.reduce((acc, d) => acc + d.length, 0) / docs.length;
  const k1 = 1.5;
  const b = 0.75;

  const df = new Map<string, number>();
  for (const d of docs) {
    for (const term of new Set(d)) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  const scored: ScoredChunk[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const d = docs[i];
    const tf = new Map<string, number>();
    for (const t of d) tf.set(t, (tf.get(t) ?? 0) + 1);

    let score = 0;
    for (const term of qTokens) {
      const f = tf.get(term) ?? 0;
      if (f === 0) continue;
      const n = df.get(term) ?? 0;
      const idf = Math.log(1 + (chunks.length - n + 0.5) / (n + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.length) / Math.max(1, avgLen))));
    }
    if (score > 0) {
      scored.push({ chunk: chunks[i], score: Number(score.toFixed(4)) });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, topK);
}
