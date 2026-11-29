export interface RawUsage {
  readonly inputTokens?: number | undefined;
  readonly outputTokens?: number | undefined;
  readonly totalTokens?: number | undefined;
  readonly inputTokenDetails?: {
    readonly noCacheTokens?: number | undefined;
    readonly cacheReadTokens?: number | undefined;
    readonly cacheWriteTokens?: number | undefined;
  };
  readonly outputTokenDetails?: {
    readonly textTokens?: number | undefined;
    readonly reasoningTokens?: number | undefined;
  };
}

/** null означає «провайдер не повідомив», і це не те саме, що 0. */
export interface TraceCostRecord {
  readonly queryId: string;
  readonly profile: 'cloud' | 'local';
  readonly mode: string;
  readonly model: string;
  readonly steps: number;
  readonly toolCalls: number;
  readonly retries: number;
  readonly inputTokens: number | null;
  readonly cacheReadTokens: number | null;
  readonly cacheWriteTokens: number | null;
  readonly outputTokens: number | null;
  readonly reasoningTokens: number | null;
  readonly durationMs: number;
  readonly estimatedListUsd: number | null;
  readonly actualBilledUsd: 0;
  readonly passed: boolean;
}

// Довідкові ціни за 1M токенів (для колонки «$ за прайсом»; фактичний рахунок = $0 на Free Tier / Ollama)
const LIST_PRICE_PER_1M: Record<string, { input: number; output: number }> = {
  'gemini-2.5-flash': { input: 0.30, output: 2.50 },
  'gemini-2.5-flash-lite': { input: 0.10, output: 0.40 },
  'gemini-3.5-flash-lite': { input: 0.10, output: 0.40 },
  'qwen3:4b': { input: 0, output: 0 },
};

function addNullable(acc: number | null, v: number | undefined): number | null {
  return v === undefined ? acc : (acc ?? 0) + v;
}

export function estimateListUsd(
  model: string,
  inputTokens: number | null,
  outputTokens: number | null,
): number | null {
  if (inputTokens === null && outputTokens === null) return null;
  const price = LIST_PRICE_PER_1M[model] ?? { input: 0.30, output: 2.50 };
  const usd = ((inputTokens ?? 0) * price.input + (outputTokens ?? 0) * price.output) / 1_000_000;
  return Number(usd.toFixed(6));
}

export function toTraceCostRecord(
  base: Omit<
    TraceCostRecord,
    | 'inputTokens'
    | 'cacheReadTokens'
    | 'cacheWriteTokens'
    | 'outputTokens'
    | 'reasoningTokens'
    | 'estimatedListUsd'
    | 'actualBilledUsd'
  >,
  usages: readonly RawUsage[],
): TraceCostRecord {
  let inputTokens: number | null = null;
  let cacheReadTokens: number | null = null;
  let cacheWriteTokens: number | null = null;
  let outputTokens: number | null = null;
  let reasoningTokens: number | null = null;

  for (const u of usages) {
    inputTokens = addNullable(inputTokens, u.inputTokens);
    cacheReadTokens = addNullable(cacheReadTokens, u.inputTokenDetails?.cacheReadTokens);
    cacheWriteTokens = addNullable(cacheWriteTokens, u.inputTokenDetails?.cacheWriteTokens);
    outputTokens = addNullable(outputTokens, u.outputTokens);
    reasoningTokens = addNullable(reasoningTokens, u.outputTokenDetails?.reasoningTokens);
  }

  return {
    ...base,
    inputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    outputTokens,
    reasoningTokens,
    estimatedListUsd: estimateListUsd(base.model, inputTokens, outputTokens),
    actualBilledUsd: 0,
  };
}

export function summariseCosts(rows: readonly TraceCostRecord[]) {
  const sum = (f: (r: TraceCostRecord) => number | null) =>
    rows.reduce((acc, r) => acc + (f(r) ?? 0), 0);
  const reported = (f: (r: TraceCostRecord) => number | null) =>
    rows.filter((r) => f(r) !== null).length;

  const passed = rows.filter((r) => r.passed).length;
  const inputTokens = sum((r) => r.inputTokens);
  const outputTokens = sum((r) => r.outputTokens);
  const totalTokens = inputTokens + outputTokens;

  const durations = rows.map((r) => r.durationMs).sort((a, b) => a - b);
  const medianDurationMs =
    durations.length === 0
      ? 0
      : durations.length % 2 === 1
        ? durations[Math.floor(durations.length / 2)]
        : Math.round((durations[durations.length / 2 - 1] + durations[durations.length / 2]) / 2);

  return {
    total: rows.length,
    passed,
    passShare: rows.length === 0 ? 0 : Number((passed / rows.length).toFixed(3)),
    inputTokens,
    inputReported: `${reported((r) => r.inputTokens)}/${rows.length}`,
    cacheReadTokens: sum((r) => r.cacheReadTokens),
    cacheReadReported: `${reported((r) => r.cacheReadTokens)}/${rows.length}`,
    outputTokens,
    outputReported: `${reported((r) => r.outputTokens)}/${rows.length}`,
    reasoningTokens: sum((r) => r.reasoningTokens),
    reasoningReported: `${reported((r) => r.reasoningTokens)}/${rows.length}`,
    totalDurationMs: sum((r) => r.durationMs),
    medianDurationMs,
    tokensPerPassed: passed === 0 ? null : Math.round(totalTokens / passed),
    estimatedListUsd: Number(sum((r) => r.estimatedListUsd).toFixed(6)),
  };
}
