import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { checkDailyBudget, recordDailyUsage, resetMemoryBudgetStore } from '../src/hardening/budget';
import { getFeatureFlags } from '../src/hardening/flags';
import { buildOtlpPayload } from '../src/hardening/otel';
import { appendMemory, filterFreshMemory, readMemory, validateMemoryEntry } from '../src/memory/store';

describe('Lab 4: memory store & hardening', () => {
  it('rejects secret-like memory entries and logs rejection', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ra-mem-'));
    try {
      const store = join(dir, 'store.jsonl');
      const rejects = join(dir, 'rejects.jsonl');
      const res = appendMemory({
        filePath: store,
        rejectLogPath: rejects,
        entry: {
          at: '2026-11-30T17:00:00Z',
          kind: 'constraint',
          text: 'Never commit api_key=super_secret_token_12345',
          sha: 'eac8dd8',
          paths: ['src/env.ts'],
          source: 'test',
        },
      });
      expect(res.ok).toBe(false);
      expect(existsSync(store)).toBe(false);
      expect(readFileSync(rejects, 'utf8')).toContain('секрет');
      expect(validateMemoryEntry({ text: 'Normal short engineering note', paths: ['src/env.ts'] }).ok).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('drops stale memory entries when referenced files changed or are missing', () => {
    const entries = readMemory('docs/memory/store.jsonl');
    expect(entries.length).toBeGreaterThanOrEqual(3);
    const changed = new Map<string, ReadonlySet<string>>([
      [entries[0].sha, new Set(['data/sample/orderflow/pricing.py'])],
    ]);
    const { fresh, staleCount } = filterFreshMemory(entries, {
      rootDir: process.cwd(),
      changedPathsBySha: changed,
    });
    expect(staleCount).toBe(1);
    expect(fresh.length).toBe(entries.length - 1);
  });

  it('enforces kill switch fail-closed when remote flag store fails', async () => {
    const prev = process.env.GLOBAL_CONFIG;
    process.env.GLOBAL_CONFIG = 'https://edge-config.example.test/ecfg_1?token=t';
    try {
      const flags = await getFeatureFlags({
        fetchFn: async () => new Response('boom', { status: 503 }),
      });
      expect(flags.agentEnabled).toBe(false);
      expect(flags.healthy).toBe(false);
      expect(flags.source).toBe('fail-closed');
    } finally {
      if (prev === undefined) delete process.env.GLOBAL_CONFIG;
      else process.env.GLOBAL_CONFIG = prev;
    }
  });

  it('enforces daily request cap in budget guard', async () => {
    resetMemoryBudgetStore();
    await recordDailyUsage({ requests: 2, inputTokens: 500, outputTokens: 100 });
    const snap = await checkDailyBudget({ limits: { maxRequests: 2 } });
    expect(snap.allowed).toBe(false);
    expect(snap.reason).toBe('budget_exhausted');
  });

  it('strips raw prompt/response fields from OTLP span attributes', () => {
    const built = buildOtlpPayload({
      name: 'refactor.request',
      startTimeMs: 1000,
      endTimeMs: 1500,
      status: 'ok',
      attributes: {
        'gen_ai.system': 'google',
        prompt: 'SENSITIVE USER PROMPT',
        response_body: 'RAW MODEL OUTPUT',
      },
    });
    const text = JSON.stringify(built.payload);
    expect(text).toContain('gen_ai.system');
    expect(text).not.toContain('SENSITIVE USER PROMPT');
    expect(text).not.toContain('RAW MODEL OUTPUT');
  });
});
