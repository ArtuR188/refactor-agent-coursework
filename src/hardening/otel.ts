import { randomBytes } from 'node:crypto';

export interface AgentSpanInput {
  readonly name: string;
  readonly startTimeMs: number;
  readonly endTimeMs: number;
  readonly status: 'ok' | 'error';
  readonly attributes: Readonly<Record<string, string | number | boolean>>;
}

const FORBIDDEN_ATTR_RE = /(?:prompt|input_text|output_text|response_body|secret|api_key|password)/i;

function parseOtlpHeaders(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of raw.split(',')) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1).trim();
    if (k && v) out[k] = v;
  }
  return out;
}

export function resolveOtlpConfig(): { endpoint: string; headers: Record<string, string> } | null {
  const explicit = (process.env.OTEL_EXPORTER_OTLP_ENDPOINT || '').trim().replace(/\/$/, '');
  if (explicit) {
    const url = explicit.endsWith('/v1/traces') ? explicit : `${explicit}/v1/traces`;
    return {
      endpoint: url,
      headers: { 'content-type': 'application/json', ...parseOtlpHeaders(process.env.OTEL_EXPORTER_OTLP_HEADERS || '') },
    };
  }
  const lfBase = (process.env.LANGFUSE_BASE_URL || '').trim().replace(/\/$/, '');
  const lfPk = (process.env.LANGFUSE_PUBLIC_KEY || '').trim();
  const lfSk = (process.env.LANGFUSE_SECRET_KEY || '').trim();
  if (lfBase && lfPk && lfSk) {
    const auth = Buffer.from(`${lfPk}:${lfSk}`).toString('base64');
    return {
      endpoint: `${lfBase}/api/public/otel/v1/traces`,
      headers: { 'content-type': 'application/json', Authorization: `Basic ${auth}` },
    };
  }
  return null;
}

export function buildOtlpPayload(span: AgentSpanInput, traceId = randomBytes(16).toString('hex')) {
  const spanId = randomBytes(8).toString('hex');
  const attrs: Array<{ key: string; value: Record<string, string | number | boolean> }> = [
    { key: 'telemetry.record_inputs', value: { boolValue: false } },
    { key: 'telemetry.record_outputs', value: { boolValue: false } },
  ];
  for (const [key, val] of Object.entries(span.attributes)) {
    if (FORBIDDEN_ATTR_RE.test(key)) continue;
    if (typeof val === 'string') attrs.push({ key, value: { stringValue: val } });
    else if (typeof val === 'boolean') attrs.push({ key, value: { boolValue: val } });
    else if (Number.isFinite(val)) attrs.push({ key, value: { doubleValue: val } });
  }
  const toNano = (ms: number) => (BigInt(Math.trunc(ms)) * 1_000_000n).toString();
  const payload = {
    resourceSpans: [{
      resource: { attributes: [{ key: 'service.name', value: { stringValue: 'refactor-agent-coursework' } }] },
      scopeSpans: [{
        scope: { name: 'refactor-agent.otel', version: '1.0.0' },
        spans: [{
          traceId, spanId, name: span.name, kind: 1,
          startTimeUnixNano: toNano(span.startTimeMs),
          endTimeUnixNano: toNano(span.endTimeMs),
          attributes: attrs,
          status: { code: span.status === 'ok' ? 1 : 2 },
        }],
      }],
    }],
  };
  return { traceId, spanId, payload };
}

export async function emitAgentSpan(
  span: AgentSpanInput,
  opts?: { fetchFn?: typeof fetch },
): Promise<{ traceId: string; exported: boolean; status?: number }> {
  const built = buildOtlpPayload(span);
  const cfg = resolveOtlpConfig();
  if (!cfg) return { traceId: built.traceId, exported: false };
  const fetchFn = opts?.fetchFn ?? fetch;
  try {
    const res = await fetchFn(cfg.endpoint, {
      method: 'POST', headers: cfg.headers, body: JSON.stringify(built.payload), signal: AbortSignal.timeout(5000),
    });
    return { traceId: built.traceId, exported: res.ok, status: res.status };
  } catch {
    return { traceId: built.traceId, exported: false };
  }
}
