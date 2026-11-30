import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { recordDailyUsage, resetMemoryBudgetStore } from '../src/hardening/budget';
import { handleMemoryPost, handleReady, handleRefactorPost } from '../src/web/handlers';

async function main(): Promise<void> {
  resetMemoryBudgetStore();
  delete process.env.GLOBAL_CONFIG;
  delete process.env.EDGE_CONFIG;

  process.env.AGENT_ENABLED = 'false';
  const ksRes = await handleRefactorPost(new Request('http://local/api/refactor', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'Які податкові ставки у calculate_tax?' }),
  }));
  const killSwitch = { status: ksRes.status, body: await ksRes.json() };

  process.env.AGENT_ENABLED = 'true';
  const memRes = await handleMemoryPost(new Request('http://local/api/memory', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'demo api_key=AIzaSyDummySecretValue123456', paths: ['src/env.ts'] }),
  }));
  const memoryFilter = { status: memRes.status, body: await memRes.json() };

  await recordDailyUsage({ requests: 1, inputTokens: 100, outputTokens: 20 });
  const readyBlocked = await handleReady({ budgetLimits: { maxRequests: 1 } });
  const capRes = await handleRefactorPost(new Request('http://local/api/refactor', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'Які податкові ставки у calculate_tax?' }),
  }), { budgetLimits: { maxRequests: 1 } });
  const budgetCap = { readyStatus: readyBlocked.status, refactorStatus: capRes.status, body: await capRes.json() };

  resetMemoryBudgetStore();
  const liveRes = await handleRefactorPost(new Request('http://local/api/refactor', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'Які податкові ставки (TAX_RATES) використовуються у calculate_tax і де це оголошено?', mode: 'hybrid+ast', useMemory: true }),
  }));
  const liveJson = (await liveRes.json()) as Record<string, unknown>;
  const liveRun = {
    status: liveRes.status, ok: liveJson.ok, modelId: liveJson.modelId, mode: liveJson.mode,
    steps: liveJson.steps, durationMs: liveJson.durationMs, usage: liveJson.usage,
    memory: liveJson.memory, verification: liveJson.verification, telemetry: liveJson.telemetry,
    error: liveJson.error,
  };

  const proof = { capturedAt: new Date().toISOString(), killSwitch, memoryFilter, budgetCap, liveRun };
  writeFileSync(resolve(process.cwd(), 'docs/traces/lab4-guardrails.json'), JSON.stringify(proof, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify(proof, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
