import { describe, expect, it } from 'vitest';

import { summariseCosts, toTraceCostRecord } from '../src/cost';
import { getModelDescriptor } from '../src/models';

describe('Models registry and token cost accounting', () => {
  it('використовує різні родини моделей для refactorer (cloud) і verifier (local ollama)', () => {
    const refactorer = getModelDescriptor('refactorer', 'cloud');
    const verifier = getModelDescriptor('verifier', 'cloud');
    expect(refactorer.family).toBe('google');
    expect(verifier.family).toBe('ollama');
  });

  it('зберігає null для неповідомлених провайдером полів usage замість 0', () => {
    const rec = toTraceCostRecord(
      {
        queryId: 'q-01',
        profile: 'cloud',
        mode: 'hybrid+ast',
        model: 'gemini-2.5-flash',
        steps: 2,
        toolCalls: 2,
        retries: 0,
        durationMs: 1200,
        passed: true,
      },
      [{ inputTokens: 500, outputTokens: 120 }],
    );
    expect(rec.inputTokens).toBe(500);
    expect(rec.outputTokens).toBe(120);
    expect(rec.cacheReadTokens).toBeNull();
    expect(rec.reasoningTokens).toBeNull();
    expect(rec.actualBilledUsd).toBe(0);

    const summary = summariseCosts([rec]);
    expect(summary.inputReported).toBe('1/1');
    expect(summary.cacheReadReported).toBe('0/1');
    expect(summary.tokensPerPassed).toBe(620);
  });
});
