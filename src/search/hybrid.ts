import { existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

import { buildPythonAstGraph, type AstCallEdge } from './ast-graph.js';
import { searchBm25 } from './bm25.js';
import { chunkPythonCodebase, tokenizeCode, type CodeChunk } from './chunk.js';
import { searchVector } from './vector.js';

export type SearchMode = 'hybrid' | 'ast' | 'hybrid+ast';

export interface SearchHit {
  readonly chunk: CodeChunk;
  readonly score: number;
  readonly source: 'hybrid' | 'ast-caller' | 'ast-callee' | 'ast-direct';
}

export interface CodeSearchResult {
  readonly ok: boolean;
  readonly mode: SearchMode;
  readonly hits: readonly SearchHit[];
  readonly astEdges: readonly AstCallEdge[];
  readonly citations: readonly string[];
  readonly latencyMs: number;
  readonly error?: string;
}

const RRF_K = 60;

export function searchCodebase(opts: {
  query: string;
  rootDir: string;
  mode: SearchMode;
  topK?: number;
}): CodeSearchResult {
  const t0 = performance.now();
  const topK = opts.topK ?? 5;

  if (!existsSync(opts.rootDir)) {
    return {
      ok: false,
      mode: opts.mode,
      hits: [],
      astEdges: [],
      citations: [],
      latencyMs: Math.round(performance.now() - t0),
      error: `Директорію не знайдено: ${opts.rootDir}`,
    };
  }

  const chunks = chunkPythonCodebase(opts.rootDir);
  const byId = new Map(chunks.map((c) => [c.id, c]));
  const rrfScores = new Map<string, number>();

  if (opts.mode === 'hybrid' || opts.mode === 'hybrid+ast') {
    const bm25 = searchBm25(chunks, opts.query, topK * 2);
    const vec = searchVector(chunks, opts.query, topK * 2);

    bm25.forEach((h, idx) => {
      rrfScores.set(h.chunk.id, (rrfScores.get(h.chunk.id) ?? 0) + 1 / (RRF_K + idx + 1));
    });
    vec.forEach((h, idx) => {
      rrfScores.set(h.chunk.id, (rrfScores.get(h.chunk.id) ?? 0) + 1 / (RRF_K + idx + 1));
    });
  }

  const hybridRanked: SearchHit[] = [...rrfScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, topK)
    .map(([id, score]) => ({
      chunk: byId.get(id)!,
      score: Number(score.toFixed(5)),
      source: 'hybrid' as const,
    }));

  if (opts.mode === 'hybrid') {
    return {
      ok: true,
      mode: opts.mode,
      hits: hybridRanked,
      astEdges: [],
      citations: hybridRanked.map((h) => h.chunk.citation),
      latencyMs: Math.round(performance.now() - t0),
    };
  }

  // Побудова AST-графа та розширення на повʼязані call-sites (1-hop callers & callees)
  const ast = buildPythonAstGraph(opts.rootDir);
  if (!ast.ok) {
    return {
      ok: false,
      mode: opts.mode,
      hits: hybridRanked,
      astEdges: [],
      citations: hybridRanked.map((h) => h.chunk.citation),
      latencyMs: Math.round(performance.now() - t0),
      error: ast.error,
    };
  }

  const queryTokens = new Set(tokenizeCode(opts.query));
  const seedSymbols = new Set<string>();

  for (const def of ast.defs) {
    if (queryTokens.has(def.symbol.toLowerCase()) || opts.query.includes(def.symbol)) {
      seedSymbols.add(def.symbol);
    }
  }
  if (opts.mode === 'hybrid+ast') {
    for (const h of hybridRanked.slice(0, 2)) {
      if (h.chunk.symbol !== '<header>' && h.chunk.symbol !== '<module>') {
        seedSymbols.add(h.chunk.symbol);
      }
    }
  }

  const relatedEdges = ast.edges.filter(
    (e) => seedSymbols.has(e.calleeSymbol) || seedSymbols.has(e.callerSymbol),
  );

  const merged = new Map<string, SearchHit>();
  if (opts.mode === 'hybrid+ast') {
    for (const h of hybridRanked) merged.set(h.chunk.id, h);
  }

  const findChunk = (file: string, symbol: string): CodeChunk | undefined =>
    chunks.find((c) => c.file === file && c.symbol === symbol);

  for (const sym of seedSymbols) {
    const def = ast.defs.find((d) => d.symbol === sym);
    if (def) {
      const c = findChunk(def.file, def.symbol);
      if (c && !merged.has(c.id)) {
        merged.set(c.id, { chunk: c, score: 0.05, source: 'ast-direct' });
      }
    }
  }

  for (const edge of relatedEdges) {
    const callerChunk = findChunk(edge.callerFile, edge.callerSymbol);
    if (callerChunk && !merged.has(callerChunk.id)) {
      merged.set(callerChunk.id, { chunk: callerChunk, score: 0.04, source: 'ast-caller' });
    }
    const targetChunk = findChunk(edge.targetFile, edge.calleeSymbol);
    if (targetChunk && !merged.has(targetChunk.id)) {
      merged.set(targetChunk.id, { chunk: targetChunk, score: 0.035, source: 'ast-callee' });
    }
  }

  const finalHits = [...merged.values()].sort((a, b) => b.score - a.score).slice(0, topK + 2);
  const citations = [...new Set(finalHits.map((h) => h.chunk.citation))];

  return {
    ok: true,
    mode: opts.mode,
    hits: finalHits,
    astEdges: relatedEdges,
    citations,
    latencyMs: Math.round(performance.now() - t0),
  };
}
