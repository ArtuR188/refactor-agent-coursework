import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { runAgentLoop } from '../agent-loop/loop.js';
import { runBaselineSingleCall } from '../baseline.js';
import { loadLocalEnv } from '../env.js';
import { checkDailyBudget, recordDailyUsage, type BudgetLimits } from '../hardening/budget.js';
import { getFeatureFlags } from '../hardening/flags.js';
import { emitAgentSpan } from '../hardening/otel.js';
import { createAiSdkCaller } from '../index.js';
import { filterFreshMemory, formatMemoryForPrompt, readMemory, validateMemoryEntry } from '../memory/store.js';
import type { SearchMode } from '../search/hybrid.js';
import type { LlmCallFn } from '../structured/schema.js';

export interface RefactorHandlerDeps {
  readonly rootDir?: string;
  readonly memoryFile?: string;
  readonly callLlm?: LlmCallFn;
  readonly modelId?: string;
  readonly budgetLimits?: Partial<BudgetLimits>;
  readonly fetchFn?: typeof fetch;
}

function jsonRes(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export async function handleHealth(): Promise<Response> {
  loadLocalEnv();
  return jsonRes({
    ok: true,
    service: 'refactor-agent-coursework',
    commit: process.env.APP_COMMIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA || 'local',
    at: new Date().toISOString(),
  });
}

export async function handleReady(deps?: RefactorHandlerDeps): Promise<Response> {
  loadLocalEnv();
  const [flags, budget] = await Promise.all([
    getFeatureFlags({ fetchFn: deps?.fetchFn }),
    checkDailyBudget({ limits: deps?.budgetLimits, fetchFn: deps?.fetchFn }),
  ]);
  const memPath = deps?.memoryFile ?? resolve(process.cwd(), 'docs/memory/store.jsonl');
  const entries = readMemory(memPath);
  const { fresh, staleCount } = filterFreshMemory(entries, { rootDir: process.cwd() });
  const hasCloudKey = Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY);
  const ready = flags.healthy && budget.healthy && budget.allowed;

  return jsonRes(
    {
      ok: ready,
      at: new Date().toISOString(),
      checks: {
        flagStore: flags.healthy,
        agentEnabled: flags.agentEnabled,
        flagSource: flags.source,
        budgetStore: budget.healthy,
        budgetAllowed: budget.allowed,
        budgetBackend: budget.backend,
        cloudKeyConfigured: hasCloudKey,
      },
      budget: {
        dateKey: budget.dateKey,
        requests: budget.requests,
        maxRequests: budget.limits.maxRequests,
        inputTokens: budget.inputTokens,
        outputTokens: budget.outputTokens,
      },
      memory: { total: entries.length, fresh: fresh.length, staleDropped: staleCount },
    },
    ready ? 200 : 503,
  );
}

export async function handleSamples(): Promise<Response> {
  const file = resolve(process.cwd(), 'evals/queries.jsonl');
  const items: Array<{ id: string; query: string; tags: string[] }> = [];
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t) continue;
      try {
        const obj = JSON.parse(t) as { id: string; query: string; tags?: string[] };
        items.push({ id: obj.id, query: obj.query, tags: obj.tags ?? [] });
      } catch {
        // пропуск битого рядка
      }
    }
  }
  return jsonRes({ ok: true, samples: items });
}

export async function handleMemoryGet(deps?: RefactorHandlerDeps): Promise<Response> {
  const memPath = deps?.memoryFile ?? resolve(process.cwd(), 'docs/memory/store.jsonl');
  const entries = readMemory(memPath);
  const { fresh, staleCount } = filterFreshMemory(entries, { rootDir: process.cwd() });
  return jsonRes({ ok: true, total: entries.length, staleDropped: staleCount, entries: fresh });
}

export async function handleMemoryPost(req: Request): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonRes({ ok: false, reason: 'невалідний JSON' }, 400);
  }
  const text = typeof body.text === 'string' ? body.text : '';
  const paths = Array.isArray(body.paths) ? body.paths.filter((p): p is string => typeof p === 'string') : [];
  const check = validateMemoryEntry({ text, paths });
  if (!check.ok) {
    return jsonRes({ ok: false, rejected: true, reason: check.reason }, 422);
  }
  return jsonRes({
    ok: true,
    rejected: false,
    note: 'Запис пройшов детермінований фільтр секретів і розміру (dry-run валідація).',
  });
}

export async function handleRefactorPost(req: Request, deps?: RefactorHandlerDeps): Promise<Response> {
  loadLocalEnv();
  const startedAt = Date.now();

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonRes({ error: 'invalid_json' }, 400);
  }

  const query = typeof body.query === 'string' ? body.query.trim() : '';
  if (!query || query.length > 1200) {
    return jsonRes({ error: 'invalid_query', detail: 'Запит має містити від 1 до 1200 символів.' }, 400);
  }

  const rawMode = typeof body.mode === 'string' ? body.mode : 'hybrid+ast';
  const mode: SearchMode | 'baseline' =
    rawMode === 'hybrid' || rawMode === 'ast' || rawMode === 'baseline' ? rawMode : 'hybrid+ast';
  const useMemory = body.useMemory !== false;

  const flags = await getFeatureFlags({ fetchFn: deps?.fetchFn });
  if (!flags.agentEnabled) {
    return jsonRes({ error: 'agent_disabled', source: flags.source, reason: flags.reason ?? 'kill_switch_off' }, 503);
  }

  const budget = await checkDailyBudget({ limits: deps?.budgetLimits, fetchFn: deps?.fetchFn });
  if (!budget.healthy) {
    return jsonRes({ error: 'budget_store_unavailable', reason: budget.reason }, 503);
  }
  if (!budget.allowed) {
    return jsonRes({ error: 'budget_exhausted', budget }, 429);
  }

  const rootDir = deps?.rootDir ?? resolve(process.cwd(), 'data/sample');
  const memPath = deps?.memoryFile ?? resolve(process.cwd(), 'docs/memory/store.jsonl');
  const { fresh, staleCount } = useMemory
    ? filterFreshMemory(readMemory(memPath), { rootDir: process.cwd() })
    : { fresh: [], staleCount: 0 };
  const memoryBlock = useMemory && fresh.length > 0 ? formatMemoryForPrompt(fresh, 1400) : '';

  let baseCallLlm: LlmCallFn;
  let modelId: string;
  try {
    if (deps?.callLlm) {
      baseCallLlm = deps.callLlm;
      modelId = deps.modelId ?? 'mock-model';
    } else {
      const caller = createAiSdkCaller('refactorer', 'cloud');
      baseCallLlm = caller.callLlm;
      modelId = caller.modelId;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'model_init_failed';
    return jsonRes({ error: 'model_unavailable', detail: msg }, 503);
  }

  const wrappedCallLlm: LlmCallFn = memoryBlock
    ? ({ system, prompt }) =>
        baseCallLlm({
          system: `${system}\n\nАКТУАЛЬНА ПАМʼЯТЬ ХАРНЕСА (перевірена за файлами):\n${memoryBlock}`,
          prompt,
        })
    : baseCallLlm;

  try {
    if (mode === 'baseline') {
      const base = await runBaselineSingleCall({ rootDir, query, callLlm: wrappedCallLlm });
      const inputTokens = Number(base.usage.inputTokens ?? 0);
      const outputTokens = Number(base.usage.outputTokens ?? 0);
      await recordDailyUsage({ requests: 1, inputTokens, outputTokens }, { fetchFn: deps?.fetchFn });
      const span = await emitAgentSpan(
        {
          name: 'refactor.baseline',
          startTimeMs: startedAt,
          endTimeMs: Date.now(),
          status: 'ok',
          attributes: { 'gen_ai.model': modelId, 'agent.mode': mode, 'gen_ai.input_tokens': inputTokens, 'gen_ai.output_tokens': outputTokens },
        },
        { fetchFn: deps?.fetchFn },
      );
      return jsonRes({
        ok: true,
        mode,
        modelId,
        status: 'completed',
        durationMs: base.durationMs,
        steps: 1,
        usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
        memory: { used: fresh.length, staleDropped: staleCount },
        baseline: { text: base.text, matchedFiles: base.matchedFiles },
        telemetry: { traceId: span.traceId, exported: span.exported },
      });
    }

    const result = await runAgentLoop({
      taskId: `web-${startedAt}`,
      query,
      rootDir,
      searchMode: mode,
      budget: { maxSteps: 3, tokenBudget: 12000, wallClockMs: 50_000 },
      callLlm: wrappedCallLlm,
    });

    let inputTokens = 0;
    let outputTokens = 0;
    for (const u of result.usages) {
      inputTokens += Number(u.inputTokens ?? 0);
      outputTokens += Number(u.outputTokens ?? 0);
    }

    await recordDailyUsage({ requests: 1, inputTokens, outputTokens }, { fetchFn: deps?.fetchFn });
    const evidenceSet = new Set(result.evidenceCitations);
    const citations = result.output?.citations ?? [];
    const unsupported = citations.filter((c) => !evidenceSet.has(c));
    const verification = {
      mode: 'deterministic-citations',
      verdict: unsupported.length === 0 ? 'pass' : 'fail',
      checkedCitations: citations.length,
      unsupportedCitations: unsupported,
    };

    const span = await emitAgentSpan(
      {
        name: 'refactor.agent',
        startTimeMs: startedAt,
        endTimeMs: Date.now(),
        status: result.status === 'failed' ? 'error' : 'ok',
        attributes: {
          'gen_ai.model': modelId,
          'agent.mode': mode,
          'agent.status': result.status,
          'agent.steps': result.steps,
          'agent.memory_used': fresh.length,
          'gen_ai.input_tokens': inputTokens,
          'gen_ai.output_tokens': outputTokens,
        },
      },
      { fetchFn: deps?.fetchFn },
    );

    return jsonRes({
      ok: result.status !== 'failed',
      mode,
      modelId,
      status: result.status,
      stopReason: result.stopReason,
      steps: result.steps,
      toolCalls: result.toolCalls,
      retries: result.retries,
      durationMs: result.durationMs,
      usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
      memory: { used: fresh.length, staleDropped: staleCount },
      evidenceCitations: result.evidenceCitations,
      output: result.output,
      verification,
      trace: result.trace,
      telemetry: { traceId: span.traceId, exported: span.exported },
      error: result.error,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'agent_run_failed';
    await emitAgentSpan(
      {
        name: 'refactor.error',
        startTimeMs: startedAt,
        endTimeMs: Date.now(),
        status: 'error',
        attributes: { 'gen_ai.model': modelId, 'agent.mode': mode },
      },
      { fetchFn: deps?.fetchFn },
    );
    return jsonRes({ error: 'agent_run_failed', detail: msg }, 500);
  }
}

export async function handleFilesGet(): Promise<Response> {
  const base = resolve(process.cwd(), 'data/sample/orderflow');
  const files: Array<{ path: string; content: string; lines: number }> = [];
  if (existsSync(base)) {
    for (const name of readdirSync(base).filter((f) => f.endsWith('.py')).sort()) {
      const content = readFileSync(resolve(base, name), 'utf8');
      files.push({ path: `orderflow/${name}`, content, lines: content.split(/\r?\n/).length });
    }
  }
  return jsonRes({ ok: true, files });
}
