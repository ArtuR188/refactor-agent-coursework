import { describe, expect, it } from 'vitest';

import { runAgentLoop } from '../src/agent-loop/loop';
import { runBaselineGrep } from '../src/baseline';

describe('End-to-end pipeline across all 3 components (offline CI)', () => {
  it('проводить запит через RAG+AST -> цикл із інструментами -> Zod-схему -> верифікатор', async () => {
    let turn = 0;
    const res = await runAgentLoop({
      taskId: 'e2e-subtotal',
      query: 'Оновити сигнатуру calculate_subtotal і перевірити виклики та тести',
      rootDir: 'data/sample',
      searchMode: 'hybrid+ast',
      budget: { maxSteps: 4, tokenBudget: 20_000, wallClockMs: 30_000 },
      budgetStopLogPath: null,
      callLlm: async () => {
        turn += 1;
        if (turn === 1) {
          return {
            text: JSON.stringify({
              action: 'tool',
              tool: 'runPythonTests',
              args: {},
            }),
            usage: { inputTokens: 400, outputTokens: 30 },
          };
        }
        return {
          text: JSON.stringify({
            action: 'final',
            response: {
              status: 'ok',
              summary: 'Зміна calculate_subtotal зачіпає orders.py та reporting.py; базові 6 тестів unittest зелені.',
              impactedFiles: ['orderflow/pricing.py', 'orderflow/orders.py', 'orderflow/reporting.py'],
              steps: ['Оновити pricing.py', 'Адаптувати виклики в orders.py і reporting.py'],
              citations: ['orderflow/pricing.py:15-19', 'orderflow/orders.py:6-32', 'orderflow/reporting.py:5-19'],
              risks: ['Порушення округлення суми у звітності'],
            },
          }),
          usage: { inputTokens: 520, outputTokens: 95 },
        };
      },
      verifierLlm: async () => ({
        text: '{"verdict":"pass","reasons":["Цитати підтверджені, call-sites повні"]}',
        usage: { inputTokens: 200, outputTokens: 25 },
      }),
    });

    expect(res.status).toBe('completed');
    expect(res.steps).toBe(2);
    expect(res.toolCalls).toBe(2);
    expect(res.verifierVerdict?.verdict).toBe('pass');
    expect(res.output?.impactedFiles).toContain('orderflow/reporting.py');
  });

  it('базовий grep знаходить підрядки без AST-графа', () => {
    const grep = runBaselineGrep('data/sample', 'calculate_subtotal');
    expect(grep.matchedFiles.length).toBeGreaterThan(0);
  });
});
