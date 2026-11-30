export interface BudgetLimits {
  readonly maxRequests: number;
  readonly maxInputTokens: number;
  readonly maxOutputTokens: number;
}

export interface BudgetSnapshot {
  readonly dateKey: string;
  readonly requests: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly limits: BudgetLimits;
  readonly allowed: boolean;
  readonly backend: 'upstash' | 'memory';
  readonly healthy: boolean;
  readonly reason?: string;
}

const memStore = new Map<string, { requests: number; inputTokens: number; outputTokens: number }>();

export function resetMemoryBudgetStore(): void {
  memStore.clear();
}

export function getBudgetLimits(overrides?: Partial<BudgetLimits>): BudgetLimits {
  return {
    maxRequests: overrides?.maxRequests ?? Number(process.env.DAILY_MAX_REQUESTS || '200'),
    maxInputTokens: overrides?.maxInputTokens ?? Number(process.env.DAILY_MAX_INPUT_TOKENS || '1000000'),
    maxOutputTokens: overrides?.maxOutputTokens ?? Number(process.env.DAILY_MAX_OUTPUT_TOKENS || '200000'),
  };
}

function getRedisCreds(): { url: string; token: string } | null {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').trim().replace(/\/$/, '');
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '').trim();
  return url && token ? { url, token } : null;
}

function todayKey(): string {
  return `refactor-agent:budget:${new Date().toISOString().slice(0, 10)}`;
}

export async function checkDailyBudget(opts?: {
  limits?: Partial<BudgetLimits>;
  fetchFn?: typeof fetch;
}): Promise<BudgetSnapshot> {
  const limits = getBudgetLimits(opts?.limits);
  const dateKey = todayKey();
  const redis = getRedisCreds();
  const fetchFn = opts?.fetchFn ?? fetch;

  let requests = 0;
  let inputTokens = 0;
  let outputTokens = 0;

  if (redis) {
    try {
      const res = await fetchFn(`${redis.url}/pipeline`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${redis.token}`, 'content-type': 'application/json' },
        body: JSON.stringify([['HGETALL', dateKey]]),
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) {
        return { dateKey, requests, inputTokens, outputTokens, limits, allowed: false, backend: 'upstash', healthy: false, reason: `redis_http_${res.status}` };
      }
      const parsed = (await res.json()) as Array<{ result?: string[] | null }>;
      const raw = parsed[0]?.result ?? [];
      for (let i = 0; i + 1 < raw.length; i += 2) {
        if (raw[i] === 'requests') requests = Number(raw[i + 1]) || 0;
        if (raw[i] === 'inputTokens') inputTokens = Number(raw[i + 1]) || 0;
        if (raw[i] === 'outputTokens') outputTokens = Number(raw[i + 1]) || 0;
      }
    } catch {
      return { dateKey, requests, inputTokens, outputTokens, limits, allowed: false, backend: 'upstash', healthy: false, reason: 'budget_store_unreachable' };
    }
  } else {
    const cur = memStore.get(dateKey);
    if (cur) {
      requests = cur.requests;
      inputTokens = cur.inputTokens;
      outputTokens = cur.outputTokens;
    }
  }

  const allowed =
    requests < limits.maxRequests &&
    inputTokens < limits.maxInputTokens &&
    outputTokens < limits.maxOutputTokens;

  return {
    dateKey,
    requests,
    inputTokens,
    outputTokens,
    limits,
    allowed,
    backend: redis ? 'upstash' : 'memory',
    healthy: true,
    reason: allowed ? undefined : 'budget_exhausted',
  };
}

export async function recordDailyUsage(
  delta: { requests?: number; inputTokens?: number; outputTokens?: number },
  opts?: { fetchFn?: typeof fetch },
): Promise<void> {
  const dateKey = todayKey();
  const req = Math.max(0, Math.trunc(delta.requests ?? 0));
  const inp = Math.max(0, Math.trunc(delta.inputTokens ?? 0));
  const out = Math.max(0, Math.trunc(delta.outputTokens ?? 0));
  const redis = getRedisCreds();
  const fetchFn = opts?.fetchFn ?? fetch;

  if (redis) {
    const cmds: Array<Array<string | number>> = [];
    if (req > 0) cmds.push(['HINCRBY', dateKey, 'requests', req]);
    if (inp > 0) cmds.push(['HINCRBY', dateKey, 'inputTokens', inp]);
    if (out > 0) cmds.push(['HINCRBY', dateKey, 'outputTokens', out]);
    if (cmds.length === 0) return;
    cmds.push(['EXPIRE', dateKey, 172800]);
    try {
      await fetchFn(`${redis.url}/pipeline`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${redis.token}`, 'content-type': 'application/json' },
        body: JSON.stringify(cmds),
        signal: AbortSignal.timeout(4000),
      });
    } catch {
      // не зриваємо відповідь користувачу при збої телеметрії лічильника
    }
    return;
  }

  const cur = memStore.get(dateKey) ?? { requests: 0, inputTokens: 0, outputTokens: 0 };
  cur.requests += req;
  cur.inputTokens += inp;
  cur.outputTokens += out;
  memStore.set(dateKey, cur);
}
