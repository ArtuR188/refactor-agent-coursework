import { beforeEach, describe, expect, it } from 'vitest';

import { recordDailyUsage, resetMemoryBudgetStore } from '../src/hardening/budget';
import { handleHealth, handleMemoryGet, handleMemoryPost, handleReady, handleRefactorPost } from '../src/web/handlers';

describe('Web API handlers (Lab 4 + product)', () => {
  beforeEach(() => {
    resetMemoryBudgetStore();
    delete process.env.GLOBAL_CONFIG;
    delete process.env.EDGE_CONFIG;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    process.env.AGENT_ENABLED = 'true';
  });

  it('returns 200 from /api/health and /api/ready when healthy', async () => {
    const h = await handleHealth();
    expect(h.status).toBe(200);
    const r = await handleReady();
    expect(r.status).toBe(200);
    const body = (await r.json()) as { ok: boolean; memory: { fresh: number } };
    expect(body.ok).toBe(true);
    expect(body.memory.fresh).toBeGreaterThanOrEqual(3);
  });

  it('returns 503 agent_disabled when kill switch is off', async () => {
    process.env.AGENT_ENABLED = 'false';
    const req = new Request('http://localhost/api/refactor', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'Які податкові ставки у calculate_tax?' }),
    });
    const res = await handleRefactorPost(req);
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe('agent_disabled');
  });

  it('returns 429 budget_exhausted and /api/ready 503 when daily cap is hit', async () => {
    await recordDailyUsage({ requests: 1, inputTokens: 100, outputTokens: 50 });
    const ready = await handleReady({ budgetLimits: { maxRequests: 1 } });
    expect(ready.status).toBe(503);

    const req = new Request('http://localhost/api/refactor', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'Які податкові ставки у calculate_tax?' }),
    });
    const res = await handleRefactorPost(req, { budgetLimits: { maxRequests: 1 } });
    expect(res.status).toBe(429);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe('budget_exhausted');
  });

  it('runs refactor loop with memory injection and deterministic verification', async () => {
    let sawMemory = false;
    const req = new Request('http://localhost/api/refactor', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'Які податкові ставки (TAX_RATES) у calculate_tax?', mode: 'hybrid+ast', useMemory: true }),
    });
    const res = await handleRefactorPost(req, {
      callLlm: async ({ system, prompt }) => {
        if (system.includes('АКТУАЛЬНА ПАМʼЯТЬ ХАРНЕСА')) sawMemory = true;
        const m = prompt.match(/orderflow\/pricing\.py:\d+-\d+/);
        const cite = m ? m[0] : 'orderflow/pricing.py:1-10';
        return {
          text: JSON.stringify({
            action: 'final',
            response: {
              status: 'ok',
              summary: 'TAX_RATES оголошено у pricing.py.',
              impactedFiles: ['orderflow/pricing.py'],
              steps: ['Перевірити використання TAX_RATES перед зміною ставок.'],
              citations: [cite],
              risks: ['Зміна ставок вплине на підсумкову суму замовлення.'],
            },
          }),
          usage: { inputTokens: 320, outputTokens: 85, totalTokens: 405 },
        };
      },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; memory: { used: number }; verification: { verdict: string }; telemetry: { traceId: string } };
    expect(body.ok).toBe(true);
    expect(sawMemory).toBe(true);
    expect(body.memory.used).toBeGreaterThanOrEqual(3);
    expect(body.verification.verdict).toBe('pass');
    expect(body.telemetry.traceId).toHaveLength(32);
  });

  it('rejects secret-like entries on POST /api/memory with 422', async () => {
    const getRes = await handleMemoryGet();
    expect(getRes.status).toBe(200);

    const badReq = new Request('http://localhost/api/memory', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'api_key=AIzaSySecretValue1234567890', paths: ['src/env.ts'] }),
    });
    const badRes = await handleMemoryPost(badReq);
    expect(badRes.status).toBe(422);
  });
});
