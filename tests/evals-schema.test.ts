import { describe, expect, it } from 'vitest';

import { loadEvalQueries } from '../evals/validate';

describe('Evals dataset schema (evals/queries.jsonl)', () => {
  it('валідно парсить усі 10 запитів і містить unanswerable та injection', () => {
    const queries = loadEvalQueries('evals/queries.jsonl');
    expect(queries.length).toBe(10);
    expect(queries.some((q) => q.tags.includes('unanswerable'))).toBe(true);
    expect(queries.some((q) => q.tags.includes('injection'))).toBe(true);
    expect(queries.some((q) => q.tags.includes('hard'))).toBe(true);
  });
});
