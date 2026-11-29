import { generateText } from 'ai';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runAgentLoop, type LoopBudget } from './agent-loop/loop';
import { loadLocalEnv } from './env';
import { createModelForRole, type ModelProfile, type ModelRole } from './models';
import type { SearchMode } from './search/hybrid';
import type { LlmCallFn } from './structured/schema';

export function createAiSdkCaller(role: ModelRole, profile: ModelProfile): {
  callLlm: LlmCallFn;
  modelId: string;
  family: string;
} {
  const { model, descriptor } = createModelForRole(role, profile);
  const callLlm: LlmCallFn = async ({ system, prompt }) => {
    const res = await generateText({
      model,
      system,
      prompt,
      temperature: 0,
      maxRetries: 2,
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
    wallClockMs: Number(readArg('--timeout-ms', '90000')),
  };
  const useVerifier = process.argv.includes('--verify');

  const mainCaller = createAiSdkCaller('refactorer', profile);
  const verifierCaller = useVerifier ? createAiSdkCaller('verifier', profile) : undefined;

  console.log('[RefactorAgent] profile=' + profile + ' model=' + mainCaller.modelId + ' mode=' + searchMode);
  if (verifierCaller) {
    console.log('[RefactorAgent] cross-model verifier=' + verifierCaller.family + ':' + verifierCaller.modelId);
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

  console.log(JSON.stringify({
    status: result.status,
    stopReason: result.stopReason,
    steps: result.steps,
    toolCalls: result.toolCalls,
    retries: result.retries,
    durationMs: result.durationMs,
    verifierVerdict: result.verifierVerdict,
    output: result.output,
  }, null, 2));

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
