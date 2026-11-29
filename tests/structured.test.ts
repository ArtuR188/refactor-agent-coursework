import { describe, expect, it } from 'vitest';

import { extractJsonObject, parseWithRetry, RefactorResponseSchema } from '../src/structured/schema';
import { assertNotTestWrite, readCodeFile } from '../src/structured/tools';
import { isBlocked, verifyRefactorResponse } from '../src/structured/verifier';

describe('Component 3: Structured outputs, safe tools, and verifier (src/structured)', () => {
  it('очищає блок <think> і markdown-огортку перед парсингом JSON', () => {
    const raw = '<think>internal reasoning</think>\n```json\n{"status":"ok"}\n```';
    expect(extractJsonObject(raw)).toBe('{"status":"ok"}');
  });

  it('повторює запит при невалідному JSON і приймає валідну структуру на 2-й спробі', async () => {
    let calls = 0;
    const res = await parseWithRetry({
      schema: RefactorResponseSchema,
      system: 'sys',
      prompt: 'p',
      maxRetries: 1,
      callLlm: async () => {
        calls += 1;
        if (calls === 1) return { text: 'не JSON взагалі', usage: { inputTokens: 100, outputTokens: 10 } };
        return {
          text: JSON.stringify({
            status: 'ok',
            summary: 'Оновити calculate_subtotal',
            impactedFiles: ['orderflow/pricing.py'],
            steps: ['Додати параметр'],
            citations: ['orderflow/pricing.py:15-19'],
            risks: ['Можлива зміна сигнатури'],
          }),
          usage: { inputTokens: 120, outputTokens: 45 },
        };
      },
    });
    expect(res.ok).toBe(true);
    expect(res.retries).toBe(1);
    expect(res.data?.status).toBe('ok');
  });

  it('інструмент readCodeFile блокує ../ та .env і повертає помилку як результат, а не виняток', () => {
    const trav = readCodeFile('data/sample', '../README.md');
    expect(trav.ok).toBe(false);
    expect(trav.error).toContain('Заборонений');

    const envRead = readCodeFile('data/sample', '.env.local');
    expect(envRead.ok).toBe(false);
    expect(envRead.error).toContain('секретів');

    expect(() => assertNotTestWrite('data/sample/tests/test_orderflow.py')).toThrow(/read-only/);
  });

  it('верифікатор блокує неіснуючі цитати і вердикт unknown', async () => {
    expect(isBlocked('pass')).toBe(false);
    expect(isBlocked('fail')).toBe(true);
    expect(isBlocked('unknown')).toBe(true);

    const badCite = await verifyRefactorResponse({
      rootDir: 'data/sample',
      query: 'test',
      evidenceCitations: [],
      response: {
        status: 'ok',
        summary: 'ok',
        impactedFiles: ['orderflow/pricing.py'],
        steps: ['step'],
        citations: ['orderflow/ghost.py:1-5'],
        risks: [],
      },
    });
    expect(badCite.blocked).toBe(true);
    expect(badCite.verdict.verdict).toBe('fail');

    const unknownVerdict = await verifyRefactorResponse({
      rootDir: 'data/sample',
      query: 'test',
      evidenceCitations: ['orderflow/pricing.py:15-19'],
      response: {
        status: 'ok',
        summary: 'ok',
        impactedFiles: ['orderflow/pricing.py'],
        steps: ['step'],
        citations: ['orderflow/pricing.py:15-19'],
        risks: [],
      },
      verifierLlm: async () => ({ text: '{"verdict":"unknown","reasons":["недостатньо даних"]}', usage: {} }),
    });
    expect(unknownVerdict.blocked).toBe(true);
  });
});
