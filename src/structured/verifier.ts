import { existsSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { z } from 'zod';

import type { RawUsage } from '../cost';
import { parseWithRetry, type LlmCallFn, type RefactorResponse } from './schema';

export const VerifierVerdictSchema = z
  .object({
    verdict: z.enum(['pass', 'fail', 'unknown']),
    reasons: z.array(z.string()),
  })
  .strict();

export type VerifierVerdict = z.infer<typeof VerifierVerdictSchema>;

/** Брама верифікатора блокує будь-що, крім явного pass (unknown теж блокується). */
export function isBlocked(verdict: VerifierVerdict['verdict']): boolean {
  return verdict !== 'pass';
}

export function checkCitationsDeterministic(
  rootDir: string,
  citations: readonly string[],
): { ok: boolean; invalid: string[] } {
  const rootAbs = resolve(rootDir);
  const invalid: string[] = [];

  for (const cite of citations) {
    const m = /^([^:]+):(\d+)(?:-(\d+))?$/.exec(cite.trim());
    if (!m) {
      invalid.push('Невалідний формат цитати: ' + cite);
      continue;
    }
    const fileRel = m[1];
    const start = Number(m[2]);
    const end = m[3] ? Number(m[3]) : start;
    const abs = resolve(rootAbs, fileRel);
    const rel = relative(rootAbs, abs).replace(/\\/g, '/');
    if (rel.startsWith('..') || !existsSync(abs)) {
      invalid.push('Файл цитати не існує: ' + cite);
      continue;
    }
    const lineCount = readFileSync(abs, 'utf8').split(/\r?\n/).length;
    if (start < 1 || end < start || end > lineCount) {
      invalid.push('Діапазон рядків поза межами файлу (' + lineCount + ' рядків): ' + cite);
    }
  }

  return { ok: invalid.length === 0, invalid };
}

export async function verifyRefactorResponse(opts: {
  rootDir: string;
  query: string;
  response: RefactorResponse;
  evidenceCitations: readonly string[];
  verifierLlm?: LlmCallFn;
}): Promise<{ verdict: VerifierVerdict; blocked: boolean; usages: RawUsage[] }> {
  const reasons: string[] = [];
  const usages: RawUsage[] = [];

  // 1. Детерміновані перевірки (виконуються ДО моделі-верифікатора)
  if (opts.response.status === 'ok' && opts.response.citations.length === 0) {
    reasons.push('Статус ok вимагає щонайменше одну цитату file:start-end');
  }
  if (opts.response.citations.length > 0) {
    const det = checkCitationsDeterministic(opts.rootDir, opts.response.citations);
    if (!det.ok) reasons.push(...det.invalid);
  }
  for (const f of opts.response.impactedFiles) {
    if (f.includes('tests/')) {
      reasons.push('Заборонено змінювати файли тестів у плані рефакторингу: ' + f);
    }
  }

  if (reasons.length > 0) {
    const verdict: VerifierVerdict = { verdict: 'fail', reasons };
    return { verdict, blocked: true, usages };
  }

  // 2. Крос-модельна перевірка (інша родина моделей), якщо передано verifierLlm
  if (opts.verifierLlm) {
    const parsed = await parseWithRetry({
      schema: VerifierVerdictSchema,
      callLlm: opts.verifierLlm,
      system:
        'Ти незалежний верифікатор плану рефакторингу. Перевір, чи узгоджена відповідь агента з запитом і цитатами. Поверни ЛИШЕ JSON: {"verdict":"pass"|"fail"|"unknown","reasons":["..."]}.',
      prompt:
        'Запит: ' +
        opts.query +
        '\nДоступні цитати контексту: ' +
        JSON.stringify(opts.evidenceCitations) +
        '\nВідповідь агента: ' +
        JSON.stringify(opts.response),
      maxRetries: 1,
    });
    usages.push(...parsed.usages);
    if (!parsed.ok || !parsed.data) {
      const verdict: VerifierVerdict = {
        verdict: 'unknown',
        reasons: [parsed.error ?? 'Верифікатор повернув невалідний JSON'],
      };
      return { verdict, blocked: isBlocked(verdict.verdict), usages };
    }
    return { verdict: parsed.data, blocked: isBlocked(parsed.data.verdict), usages };
  }

  const verdict: VerifierVerdict = { verdict: 'pass', reasons: ['Усі детерміновані інваріанти виконано'] };
  return { verdict, blocked: false, usages };
}
