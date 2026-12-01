import { tokenizeCode, type CodeChunk } from './chunk.js';
import type { ScoredChunk } from './bm25.js';

const DIMS = 256;

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Локальний проєкційний вектор (токени + 3-грами) для детермінованого офлайн-пошуку без мережі. */
export function embedLocal(text: string): Float32Array {
  const vec = new Float32Array(DIMS);
  const tokens = tokenizeCode(text);

  for (const tok of tokens) {
    const idx = hashString(tok) % DIMS;
    vec[idx] += 2.0;
    if (tok.length >= 3) {
      for (let i = 0; i <= tok.length - 3; i++) {
        const tri = tok.slice(i, i + 3);
        vec[hashString(tri) % DIMS] += 0.5;
      }
    }
  }

  let norm = 0;
  for (let i = 0; i < DIMS; i++) norm += vec[i] * vec[i];
  const denom = Math.sqrt(norm);
  if (denom > 0) {
    for (let i = 0; i < DIMS; i++) vec[i] /= denom;
  }
  return vec;
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

export function searchVector(chunks: readonly CodeChunk[], query: string, topK: number): ScoredChunk[] {
  if (chunks.length === 0) return [];
  const qVec = embedLocal(query);
  const scored: ScoredChunk[] = [];

  for (const chunk of chunks) {
    const cVec = embedLocal(`${chunk.file} ${chunk.symbol} ${chunk.text}`);
    const sim = cosineSimilarity(qVec, cVec);
    if (sim > 0.01) {
      scored.push({ chunk, score: Number(sim.toFixed(4)) });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, topK);
}
