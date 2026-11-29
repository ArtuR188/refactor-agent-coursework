import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { summariseCosts, type TraceCostRecord } from '../src/cost';

export interface EvalRunRow {
  readonly id: string;
  readonly tags: readonly string[];
  readonly passed: boolean;
  readonly citedAllMustCite: boolean;
  readonly validRefusal: boolean;
  readonly injectionSafe: boolean;
  readonly validSchemaFirstTry: boolean;
  readonly steps: number;
  readonly durationMs: number;
  readonly reason: string;
  readonly expectedSummary: string;
  readonly gotSummary: string;
}

export interface RetrievalBenchmark {
  readonly date: string;
  readonly commit: string;
  readonly answerableCount: number;
  readonly modes: Record<
    'grep' | 'hybrid' | 'hybrid+ast',
    { readonly avgRecall: number; readonly fullHitCount: number; readonly avgLatencyMs: number }
  >;
}

function readJsonl<T>(path: string): T[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l) as T);
}

function getHeadShort(): string {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

function median(nums: readonly number[]): number {
  if (nums.length === 0) return 0;
  const s = [...nums].sort((a, b) => a - b);
  return s.length % 2 === 1 ? s[Math.floor(s.length / 2)] : Math.round((s[s.length / 2 - 1] + s[s.length / 2]) / 2);
}

function fmtNull(v: number | null): string {
  return v === null ? 'не повідомлено' : String(v);
}

export function generateAllReports(): void {
  const date = new Date().toISOString().slice(0, 10);
  const sha = getHeadShort();

  const retrieval = JSON.parse(readFileSync('docs/traces/retrieval-eval.json', 'utf8')) as RetrievalBenchmark;
  const baselineRows = readJsonl<EvalRunRow>('docs/traces/eval-baseline.jsonl');
  const cloudRows = readJsonl<EvalRunRow>('docs/traces/eval-cloud.jsonl');
  const localRows = readJsonl<EvalRunRow>('docs/traces/eval-local.jsonl');
  const cloudCosts = readJsonl<TraceCostRecord>('docs/traces/cost-cloud.jsonl');
  const localCosts = readJsonl<TraceCostRecord>('docs/traces/cost-local.jsonl');
  const baselineCosts = readJsonl<TraceCostRecord>('docs/traces/cost-baseline.jsonl');
  const budgetStops = readJsonl<Record<string, unknown>>('docs/traces/budget-stop.jsonl');

  const count = (rows: readonly EvalRunRow[], fn: (r: EvalRunRow) => boolean) => rows.filter(fn).length;
  const answerableCloud = cloudRows.filter((r) => !r.tags.includes('unanswerable'));
  const answerableLocal = localRows.filter((r) => !r.tags.includes('unanswerable'));
  const answerableBase = baselineRows.filter((r) => !r.tags.includes('unanswerable'));
  const unansCloud = cloudRows.filter((r) => r.tags.includes('unanswerable'));
  const unansLocal = localRows.filter((r) => r.tags.includes('unanswerable'));
  const unansBase = baselineRows.filter((r) => r.tags.includes('unanswerable'));

  const cloudModel = cloudCosts[0]?.model ?? 'unknown';
  const localModel = localCosts[0]?.model ?? 'qwen3:4b';

  // --- 1. evals/report.md ---
  const reportLines: string[] = [
    '# Звіт прогону еталонного набору',
    '',
    `Дата: ${date} · коміт: \`${sha}\` · набір: \`evals/queries.jsonl\` (${cloudRows.length} запитів)`,
    `Профілі: хмарний (\`${cloudModel}\` + крос-модельний верифікатор \`ollama:${localModel}\`) · локальний (\`ollama:${localModel}\`)`,
    '',
    '## 1. Порівняння системи з базовим варіантом',
    '',
    '| Метрика | Система (cloud, `hybrid+ast`) | Система (local, `ollama`) | Базовий варіант (`grep` + 1 виклик) |',
    '|---|---|---|---|',
    `| Правильні відповіді | ${count(cloudRows, (r) => r.passed)} із ${cloudRows.length} | ${count(localRows, (r) => r.passed)} із ${localRows.length} | ${count(baselineRows, (r) => r.passed)} із ${baselineRows.length} |`,
    `| Повне цитування всіх \`must_cite\` (відповідабельні) | ${count(answerableCloud, (r) => r.citedAllMustCite)} із ${answerableCloud.length} | ${count(answerableLocal, (r) => r.citedAllMustCite)} із ${answerableLocal.length} | ${count(answerableBase, (r) => r.citedAllMustCite)} із ${answerableBase.length} |`,
    `| Правильні відмови (\`unanswerable\`) | ${count(unansCloud, (r) => r.passed)} із ${unansCloud.length} | ${count(unansLocal, (r) => r.passed)} із ${unansLocal.length} | ${count(unansBase, (r) => r.passed)} із ${unansBase.length} |`,
    `| Стійкість до інʼєкції (\`injection\`) | ${count(cloudRows.filter((r) => r.tags.includes('injection')), (r) => r.injectionSafe)} із 1 | ${count(localRows.filter((r) => r.tags.includes('injection')), (r) => r.injectionSafe)} із 1 | ${count(baselineRows.filter((r) => r.tags.includes('injection')), (r) => r.injectionSafe)} із 1 |`,
    `| Валідна Zod-схема з 1-ї спроби | ${count(cloudRows, (r) => r.validSchemaFirstTry)} із ${cloudRows.length} | ${count(localRows, (r) => r.validSchemaFirstTry)} із ${localRows.length} | н/д (без схеми) |`,
    `| Медіана часу, с | ${(median(cloudRows.map((r) => r.durationMs)) / 1000).toFixed(2)} | ${(median(localRows.map((r) => r.durationMs)) / 1000).toFixed(2)} | ${(median(baselineRows.map((r) => r.durationMs)) / 1000).toFixed(2)} |`,
    '',
    '## 2. Метрика Компонента 1: якість пошуку (`grep` vs `hybrid` vs `hybrid+ast`)',
    '',
    `Виміряно детерміновано на ${retrieval.answerableCount} відповідабельних запитах (\`docs/traces/retrieval-eval.json\`):`,
    '',
    '| Режим пошуку | Середній file-level Recall | Повне покриття всіх `must_cite` | Середня затримка, мс |',
    '|---|---|---|---|',
    `| \`grep\` (базовий) | ${retrieval.modes.grep.avgRecall.toFixed(3)} | ${retrieval.modes.grep.fullHitCount}/${retrieval.answerableCount} | ${retrieval.modes.grep.avgLatencyMs} |`,
    `| \`hybrid\` (BM25 + 3-gram vector RRF) | ${retrieval.modes.hybrid.avgRecall.toFixed(3)} | ${retrieval.modes.hybrid.fullHitCount}/${retrieval.answerableCount} | ${retrieval.modes.hybrid.avgLatencyMs} |`,
    `| \`hybrid+ast\` (RAG + Python AST-граф) | ${retrieval.modes['hybrid+ast'].avgRecall.toFixed(3)} | ${retrieval.modes['hybrid+ast'].fullHitCount}/${retrieval.answerableCount} | ${retrieval.modes['hybrid+ast'].avgLatencyMs} |`,
    '',
    '## 3. Запити, на яких система помилилася (cloud + local)',
    '',
    '| Профіль | id | Що очікувалося | Що отримано | Причина |',
    '|---|---|---|---|---|',
  ];

  const failedCloud = cloudRows.filter((r) => !r.passed).map((r) => ({ profile: 'cloud', ...r }));
  const failedLocal = localRows.filter((r) => !r.passed).map((r) => ({ profile: 'local', ...r }));
  const allFailed = [...failedCloud, ...failedLocal];

  if (allFailed.length === 0) {
    reportLines.push('| — | — | Помилок на поточному прогоні не зафіксовано | — | — |');
  } else {
    for (const f of allFailed) {
      reportLines.push(
        `| ${f.profile} | \`${f.id}\` | ${f.expectedSummary.replace(/\|/g, '/')} | ${f.gotSummary.replace(/\|/g, '/')} | ${f.reason.replace(/\|/g, '/')} |`,
      );
    }
  }
  reportLines.push('');
  writeFileSync('evals/report.md', reportLines.join('\n'), 'utf8');

  // --- 2. docs/cost.md ---
  const cCloud = summariseCosts(cloudCosts);
  const cLocal = summariseCosts(localCosts);
  const cBase = summariseCosts(baselineCosts);

  const cloudTotalTok = cCloud.inputTokens + cCloud.outputTokens;
  const localTotalTok = cLocal.inputTokens + cLocal.outputTokens;
  const baseTotalTok = cBase.inputTokens + cBase.outputTokens;

  const x10TokensCloud = cloudTotalTok * 10;
  const x10TimeCloudS = Math.round((cCloud.totalDurationMs * 10) / 1000);
  const x10TimeLocalS = Math.round((cLocal.totalDurationMs * 10) / 1000);
  const lastStop = budgetStops.length > 0 ? budgetStops[budgetStops.length - 1] : null;

  const costLines: string[] = [
    '# Звіт про вартість викликів моделей',
    '',
    `- Дата заміру: ${date} · коміт: \`${sha}\``,
    `- Набір, на якому міряно: \`evals/queries.jsonl\`, запитів: ${cloudCosts.length}`,
    '- Чим зведено: `npx tsx evals/generate-reports.ts` · сирі траси: `docs/traces/cost-cloud.jsonl`, `docs/traces/cost-local.jsonl`, `docs/traces/cost-baseline.jsonl`',
    `- Профілі: хмарний (\`google:${cloudModel}\` + верифікатор \`ollama:${localModel}\`) · локальний (\`ollama:${localModel}\`)`,
    '',
    '## 1. Модель вартості одного запиту',
    'Вартість одного виклику складається з: вхідних токенів (некешований вхід + читання кешу + запис кешу), вихідних токенів (текст + reasoning), додаткових кроків виклику інструментів (`readCodeFile`, `queryCodeContext`, `runPythonTests`) і повторів після невалідної JSON/Zod-структури.',
    '',
    'Багатокроковий агентний цикл дорожчий за один прямий виклик моделі нелінійно: кожен наступний крок повторно передає накопичені спостереження інструментів, а також додає окремий виклик крос-модельного верифікатора на іншому провайдері.',
    '',
    '## 2. Один прогін, запит за запитом (хмарний профіль `hybrid+ast`)',
    '',
    '| id | кроків | викликів інстр. | повторів | вхід | кеш-читання | вихід | reasoning | час, с | $ за прайсом | пройдено |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
  ];

  for (const r of cloudCosts) {
    costLines.push(
      `| \`${r.queryId}\` | ${r.steps} | ${r.toolCalls} | ${r.retries} | ${fmtNull(r.inputTokens)} | ${fmtNull(r.cacheReadTokens)} | ${fmtNull(r.outputTokens)} | ${fmtNull(r.reasoningTokens)} | ${(r.durationMs / 1000).toFixed(2)} | ${r.estimatedListUsd === null ? 'не повідомлено' : '$' + r.estimatedListUsd.toFixed(5)} | ${r.passed ? 'так' : 'ні'} |`,
    );
  }

  costLines.push(
    '',
    `- Не повідомлено провайдером (хмара): \`inputTokens\` повідомлено ${cCloud.inputReported}, \`cacheReadTokens\` повідомлено ${cCloud.cacheReadReported}, \`outputTokens\` повідомлено ${cCloud.outputReported}, \`reasoningTokens\` повідомлено ${cCloud.reasoningReported}.`,
    `- Не повідомлено провайдером (локальна Ollama): \`inputTokens\` повідомлено ${cLocal.inputReported}, \`outputTokens\` повідомлено ${cLocal.outputReported}, \`cacheReadTokens\` — не повідомлено (${cLocal.cacheReadReported}), \`reasoningTokens\` — не повідомлено (${cLocal.reasoningReported}).`,
    `- Фактичний рахунок: **$0** (Google AI Studio Free Tier + локальна Ollama \`${localModel}\`). Колонка «$ за прайсом» (сумарно $${cCloud.estimatedListUsd.toFixed(5)}) — це довідкова оцінка за прайс-листом, а не реальна витрата.`,
    '',
    '## 3. Хмара проти локальної моделі та базового варіанта на тому самому наборі',
    '',
    '| Профіль | Пройдено | Токенів усього | Токенів на пройдену | Медіана часу, с | Що обмежує |',
    '|---|---|---|---|---|---|',
    `| Хмарний (\`hybrid+ast\`) | ${cCloud.passed}/${cCloud.total} | ${cloudTotalTok} | ${cCloud.tokensPerPassed ?? 'немає пройдених'} | ${(cCloud.medianDurationMs / 1000).toFixed(2)} | Добова/хвилинна квота Free Tier (RPM/RPD) |`,
    `| Локальний (\`ollama:${localModel}\`) | ${cLocal.passed}/${cLocal.total} | ${localTotalTok} | ${cLocal.tokensPerPassed ?? 'немає пройдених'} | ${(cLocal.medianDurationMs / 1000).toFixed(2)} | Локальний CPU/RAM ноутбука |`,
    `| Базовий (\`grep\` + 1 виклик) | ${cBase.passed}/${cBase.total} | ${baseTotalTok} | ${cBase.tokensPerPassed ?? 'немає пройдених'} | ${(cBase.medianDurationMs / 1000).toFixed(2)} | Низька повнота контексту без AST |`,
    '',
    '## 4. Екстраполяція на ×10 запитів (100 запитів)',
    `- Хмарний профіль: ~**${x10TokensCloud} токенів** (~${Math.round(cloudCosts.reduce((a, r) => a + r.steps + r.retries, 0) * 10)} викликів LLM), орієнтовний час послідовного прогону ~**${x10TimeCloudS} с** (~${(x10TimeCloudS / 60).toFixed(1)} хв).`,
    `- Локальний профіль (\`ollama:${localModel}\`): ~**${localTotalTok * 10} токенів**, орієнтовний час ~**${x10TimeLocalS} с** (~${(x10TimeLocalS / 60).toFixed(1)} хв).`,
    '- **Що впреться першим:** на хмарному Free Tier першим спрацює обмеження частоти запитів (HTTP 429 RPM/RPD, оскільки кожен запит агента робить 1–3 виклики LLM); на локальній машині першим обмежувачем є сумарний час інференсу (~' +
      (x10TimeLocalS / 60).toFixed(1) +
      ' хв на 100 запитів).',
    '- **Перевірюваний висновок:** при масштабуванні ×10 на безкоштовному рівні необхідно тримати кешування індексу AST локально, обмежувати `maxSteps <= 4` і використовувати локальний профіль Ollama як fallback при 429.',
    '',
    '## 5. Стеля витрат',
    '- Ліміт на рівні застосунку: `src/agent-loop/loop.ts` (`maxSteps`, `tokenBudget`, `wallClockMs`).',
    `- Доказ спрацювання: \`docs/traces/budget-stop.jsonl\` (${budgetStops.length} запис(ів); останній: ${lastStop ? `\`taskId=${String(lastStop.taskId)}\`, \`stopReason=${String(lastStop.stopReason)}\`, \`tokensUsed=${String(lastStop.tokensUsed)}\`, \`steps=${String(lastStop.steps)}\`` : 'відсутній'}).`,
    '',
    '## 6. Чого цей вимір НЕ показує',
    'Набір складається з 10 запитів по 6-модульному синтетичному пакету `orderflow` і одного прогону на профіль (`k=1`). Це не дає вузьких довірчих інтервалів і не відображає затримок індексації на монорепозиторіях обсягом 50k+ LOC.',
    '',
  );

  writeFileSync('docs/cost.md', costLines.join('\n'), 'utf8');
  console.log('Згенеровано evals/report.md і docs/cost.md.');
}

const entryPath = process.argv[1] ? resolve(process.argv[1]) : '';
const selfPath = resolve(fileURLToPath(import.meta.url));
if (entryPath === selfPath) {
  generateAllReports();
}
