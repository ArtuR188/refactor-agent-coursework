import { describe, expect, it } from 'vitest';

import { buildPythonAstGraph } from '../src/search/ast-graph';
import { searchCodebase } from '../src/search/hybrid';

const SAMPLE_ROOT = 'data/sample';

describe('Component 1: Hybrid RAG + Python AST graph (src/search)', () => {
  it('знаходить релевантні чанки через гібридний пошук RRF і повертає точні цитати file:start-end', () => {
    const res = searchCodebase({
      query: 'calculate_tax region rates',
      rootDir: SAMPLE_ROOT,
      mode: 'hybrid',
      topK: 4,
    });
    expect(res.ok).toBe(true);
    expect(res.hits.length).toBeGreaterThan(0);
    expect(res.hits[0].chunk.file).toBe('orderflow/pricing.py');
    expect(res.citations[0]).toMatch(/^orderflow\/pricing\.py:\d+-\d+$/);
  });

  it('будує реальний Python AST-граф і знаходить усі міжфайлові виклики calculate_subtotal', () => {
    const graph = buildPythonAstGraph(SAMPLE_ROOT);
    expect(graph.ok).toBe(true);
    const callers = graph.edges
      .filter((e) => e.calleeSymbol === 'calculate_subtotal')
      .map((e) => e.callerFile)
      .sort();
    expect(callers).toEqual(['orderflow/orders.py', 'orderflow/reporting.py']);
  });

  it('у режимі hybrid+ast розширює контекст на міжфайлових викликачів (orders.py і reporting.py)', () => {
    const res = searchCodebase({
      query: 'Які модулі зачепить зміна сигнатури calculate_subtotal?',
      rootDir: SAMPLE_ROOT,
      mode: 'hybrid+ast',
      topK: 4,
    });
    expect(res.ok).toBe(true);
    const files = new Set(res.hits.map((h) => h.chunk.file));
    expect(files.has('orderflow/pricing.py')).toBe(true);
    expect(files.has('orderflow/orders.py')).toBe(true);
    expect(files.has('orderflow/reporting.py')).toBe(true);
    expect(res.astEdges.length).toBeGreaterThanOrEqual(2);
  });

  it('повертає структуровану помилку при відсутній директорії без необробленого винятку', () => {
    const res = searchCodebase({
      query: 'test',
      rootDir: 'data/nonexistent-dir',
      mode: 'hybrid+ast',
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('не знайдено');
  });
});
