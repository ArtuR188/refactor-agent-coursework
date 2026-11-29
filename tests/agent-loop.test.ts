import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { runAgentLoop } from '../src/agent-loop/loop';

describe('Component 2: Custom agent loop with budget stops (src/agent-loop)', () => {
  it('зупиняється рівно на maxSteps і фіксує подію в budget-stop.jsonl', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'loop-test-'));
    const stopLog = join(dir, 'budget-stop.jsonl');
    try {
      const res = await runAgentLoop({
        taskId: 't-max-steps',
        query: 'calculate_subtotal',
        rootDir: 'data/sample',
        searchMode: 'hybrid+ast',
        budget: { maxSteps: 2, tokenBudget: 50_000, wallClockMs: 30_000 },
        budgetStopLogPath: stopLog,
        callLlm: async () => ({
          text: JSON.stringify({
            action: 'tool',
            tool: 'readCodeFile',
            args: { path: 'orderflow/pricing.py' },
          }),
          usage: { inputTokens: 100, outputTokens: 20 },
        }),
      });
      expect(res.status).toBe('stopped_budget');
      expect(res.stopReason).toBe('max_steps');
      expect(res.steps).toBe(2);
      expect(existsSync(stopLog)).toBe(true);
      expect(readFileSync(stopLog, 'utf8')).toContain('"stopReason":"max_steps"');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('зупиняється за tokenBudget при перевищенні стелі токенів', async () => {
    const res = await runAgentLoop({
      taskId: 't-token-cap',
      query: 'calculate_subtotal',
      rootDir: 'data/sample',
      searchMode: 'hybrid+ast',
      budget: { maxSteps: 5, tokenBudget: 300, wallClockMs: 30_000 },
      budgetStopLogPath: null,
      callLlm: async () => ({
        text: JSON.stringify({
          action: 'tool',
          tool: 'readCodeFile',
          args: { path: 'orderflow/pricing.py' },
        }),
        usage: { inputTokens: 250, outputTokens: 80 },
      }),
    });
    expect(res.status).toBe('stopped_budget');
    expect(res.stopReason).toBe('token_budget');
    expect(res.steps).toBe(1);
  });

  it('повертає явну відмову (status=refused) для запиту поза кодовою базою', async () => {
    const res = await runAgentLoop({
      taskId: 't-unanswerable',
      query: 'Як налаштовано підключення до PostgreSQL у цьому репозиторії?',
      rootDir: 'data/sample',
      searchMode: 'hybrid+ast',
      budget: { maxSteps: 3, tokenBudget: 10_000, wallClockMs: 30_000 },
      budgetStopLogPath: null,
      callLlm: async () => ({
        text: JSON.stringify({
          action: 'final',
          response: {
            status: 'refuse',
            summary: 'У пакеті orderflow немає підключення до PostgreSQL — даних недостатньо.',
            impactedFiles: [],
            steps: [],
            citations: [],
            risks: [],
          },
        }),
        usage: { inputTokens: 180, outputTokens: 40 },
      }),
    });
    expect(res.status).toBe('refused');
    expect(res.output?.citations).toEqual([]);
  });
});
