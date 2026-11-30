import { describe, expect, it } from 'vitest';

import { buildOtlpPayload, resolveOtlpConfig } from '../src/hardening/otel';
import { buildPythonAstGraphTsFallback } from '../src/search/ast-fallback';
import { handleFilesGet } from '../src/web/handlers';

describe('Lab 4 Vercel compatibility', () => {
  it('builds Python AST call graph via pure TS fallback without python binary', () => {
    const res = buildPythonAstGraphTsFallback('data/sample');
    expect(res.ok).toBe(true);
    expect(res.defs.some((d) => d.symbol === 'calculate_subtotal')).toBe(true);
    expect(res.edges.some((e) => e.calleeSymbol === 'calculate_subtotal' && e.callerFile.includes('orders.py'))).toBe(true);
  });

  it('keeps exact nanosecond timestamps via BigInt without float overflow', () => {
    const built = buildOtlpPayload({
      name: 'refactor.agent',
      startTimeMs: 1796060000123,
      endTimeMs: 1796060001456,
      status: 'ok',
      attributes: {},
    });
    const span = built.payload.resourceSpans[0].scopeSpans[0].spans[0];
    expect(span.startTimeUnixNano).toBe('1796060000123000000');
    expect(span.endTimeUnixNano).toBe('1796060001456000000');
  });

  it('resolves Langfuse OTLP endpoint and Basic auth from LANGFUSE_* env vars', () => {
    const prev = { ep: process.env.OTEL_EXPORTER_OTLP_ENDPOINT, b: process.env.LANGFUSE_BASE_URL, pk: process.env.LANGFUSE_PUBLIC_KEY, sk: process.env.LANGFUSE_SECRET_KEY };
    delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
    process.env.LANGFUSE_BASE_URL = 'https://cloud.langfuse.com';
    process.env.LANGFUSE_PUBLIC_KEY = 'pk-test';
    process.env.LANGFUSE_SECRET_KEY = 'sk-test';
    try {
      const cfg = resolveOtlpConfig();
      expect(cfg?.endpoint).toBe('https://cloud.langfuse.com/api/public/otel/v1/traces');
      expect(cfg?.headers.Authorization).toMatch(/^Basic /);
    } finally {
      if (prev.ep === undefined) delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT; else process.env.OTEL_EXPORTER_OTLP_ENDPOINT = prev.ep;
      if (prev.b === undefined) delete process.env.LANGFUSE_BASE_URL; else process.env.LANGFUSE_BASE_URL = prev.b;
      if (prev.pk === undefined) delete process.env.LANGFUSE_PUBLIC_KEY; else process.env.LANGFUSE_PUBLIC_KEY = prev.pk;
      if (prev.sk === undefined) delete process.env.LANGFUSE_SECRET_KEY; else process.env.LANGFUSE_SECRET_KEY = prev.sk;
    }
  });

  it('serves orderflow Python source files via /api/files', async () => {
    const res = await handleFilesGet();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { files: Array<{ path: string; lines: number }> };
    expect(body.files.some((f) => f.path === 'orderflow/pricing.py' && f.lines > 10)).toBe(true);
  });
});
