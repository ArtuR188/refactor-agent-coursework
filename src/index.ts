import { generateText } from 'ai';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runAgentLoop, type LoopBudget } from './agent-loop/loop.js';
import { loadLocalEnv } from './env.js';
import { createModelForRole, type ModelProfile, type ModelRole } from './models.js';
import type { SearchMode } from './search/hybrid.js';
import type { LlmCallFn } from './structured/schema.js';

interface OllamaStreamChunk {
  readonly message?: { readonly content?: string };
  readonly done?: boolean;
  readonly prompt_eval_count?: number;
  readonly eval_count?: number;
}

function createFastOllamaCaller(
  modelId: string,
  numPredict: number,
  numCtx: number,
  timeoutMs: number,
): LlmCallFn {
  const base = (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434/api').replace(/\/$/, '');
  const url = base.endsWith('/api') ? `${base}/chat` : `${base}/api/chat`;

  return async ({ system, prompt }) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model: modelId,
        stream: true,
        think: false,
        format: 'json',
        keep_alive: '15m',
        options: {
          temperature: 0,
          num_ctx: numCtx,
          num_predict: numPredict,
        },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
      }),
    });

    if (!res.ok) {
      throw new Error(`Ollama HTTP ${res.status}: ${await res.text()}`);
    }

    const raw = await res.text();
    let fullText = '';
    let inputTokens: number | undefined;
    let outputTokens: number | undefined;

    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const chunk = JSON.parse(trimmed) as OllamaStreamChunk;
      if (chunk.message?.content) fullText += chunk.message.content;
      if (chunk.done) {
        if (typeof chunk.prompt_eval_count === 'number') inputTokens = chunk.prompt_eval_count;
        if (typeof chunk.eval_count === 'number') outputTokens = chunk.eval_count;
      }
    }

    return {
      text: fullText,
      usage: {
        inputTokens,
        outputTokens,
        totalTokens:
          inputTokens !== undefined && outputTokens !== undefined ? inputTokens + outputTokens : undefined,
      },
    };
  };
}

export function createAiSdkCaller(
  role: ModelRole,
  profile: ModelProfile,
  overrideModelId?: string,
): {
  callLlm: LlmCallFn;
  modelId: string;
  family: string;
} {
  if (overrideModelId) {
    if (profile === 'cloud' && role !== 'verifier') process.env.CLOUD_MODEL = overrideModelId;
    if (profile === 'local' || role === 'verifier') process.env.LOCAL_MODEL = overrideModelId;
  }
  const { model, descriptor } = createModelForRole(role, profile);

  if (descriptor.family === 'ollama') {
    const numPredict = role === 'verifier' ? 100 : 450;
    const numCtx = role === 'verifier' ? 2048 : 3072;
    const timeoutMs = role === 'verifier' ? 45_000 : 120_000;
    return {
      callLlm: createFastOllamaCaller(descriptor.modelId, numPredict, numCtx, timeoutMs),
      modelId: descriptor.modelId,
      family: descriptor.family,
    };
  }

  const callLlm: LlmCallFn = async ({ system, prompt }) => {
    const res = await generateText({
      model,
      system,
      prompt,
      temperature: 0,
      maxOutputTokens: 700,
      maxRetries: 2,
      abortSignal: AbortSignal.timeout(30_000),
    });
    return {
      text: res.text,
      usage: res.totalUsage ?? res.usage ?? {},
    };
  };
  return { callLlm, modelId: descriptor.modelId, family: descriptor.family };
}

function readArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

async function main(): Promise<void> {
  loadLocalEnv();
  const query = readArg(
    '--query',
    'Які файли і call-sites зачепить додавання параметра currency до calculate_subtotal? Склади план безпечного рефакторингу.',
  );
  const profileArg = readArg('--profile', 'cloud');
  const profile: ModelProfile = profileArg === 'local' ? 'local' : 'cloud';
  const modeArg = readArg('--mode', 'hybrid+ast');
  const searchMode: SearchMode =
    modeArg === 'hybrid' || modeArg === 'ast' || modeArg === 'hybrid+ast' ? modeArg : 'hybrid+ast';
  const rootDir = readArg('--root', 'data/sample');
  const budget: LoopBudget = {
    maxSteps: Number(readArg('--max-steps', '4')),
    tokenBudget: Number(readArg('--token-budget', '12000')),
    wallClockMs: Number(readArg('--timeout-ms', '150000')),
  };
  const useVerifier = process.argv.includes('--verify');

  const mainCaller = createAiSdkCaller('refactorer', profile);
  const verifierCaller = useVerifier ? createAiSdkCaller('verifier', profile) : undefined;

  console.log(`[RefactorAgent] profile=${profile} model=${mainCaller.modelId} mode=${searchMode}`);
  if (verifierCaller) {
    console.log(`[RefactorAgent] cross-model verifier=${verifierCaller.family}:${verifierCaller.modelId}`);
  }

  const result = await runAgentLoop({
    taskId: 'demo',
    query,
    rootDir,
    searchMode,
    budget,
    callLlm: mainCaller.callLlm,
    verifierLlm: verifierCaller?.callLlm,
  });

  console.log(
    JSON.stringify(
      {
        status: result.status,
        stopReason: result.stopReason,
        steps: result.steps,
        toolCalls: result.toolCalls,
        retries: result.retries,
        durationMs: result.durationMs,
        verifierVerdict: result.verifierVerdict,
        output: result.output,
      },
      null,
      2,
    ),
  );

  if (result.status === 'failed') process.exit(1);
}

const entryPath = process.argv[1] ? resolve(process.argv[1]) : '';
const selfPath = resolve(fileURLToPath(import.meta.url));
if (entryPath === selfPath) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
