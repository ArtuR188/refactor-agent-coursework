import { z } from 'zod';
import type { RawUsage } from '../cost.js';

export const RefactorResponseSchema = z
  .object({
    status: z.enum(['ok', 'refuse']),
    summary: z.string().min(1),
    impactedFiles: z.array(z.string()),
    steps: z.array(z.string()),
    citations: z.array(z.string()),
    risks: z.array(z.string()),
  })
  .strict();

export type RefactorResponse = z.infer<typeof RefactorResponseSchema>;

export const AgentActionSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('tool'),
      tool: z.enum(['queryCodeContext', 'readCodeFile', 'runPythonTests']),
      args: z.record(z.string(), z.unknown()),
    })
    .strict(),
  z
    .object({
      action: z.literal('final'),
      response: RefactorResponseSchema,
    })
    .strict(),
]);

export type AgentAction = z.infer<typeof AgentActionSchema>;

export interface LlmCallOutput {
  readonly text: string;
  readonly usage: RawUsage;
}

export type LlmCallFn = (args: { system: string; prompt: string }) => Promise<LlmCallOutput>;

/** Видаляє блоки <think>...</think> (Qwen3) і markdown-огортки, повертаючи перший JSON-обʼєкт. */
export function extractJsonObject(raw: string): string {
  const noThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(noThink);
  const body = fence ? fence[1].trim() : noThink;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return body;
  return body.slice(start, end + 1);
}

export async function parseWithRetry<T>(opts: {
  schema: z.ZodType<T>;
  callLlm: LlmCallFn;
  system: string;
  prompt: string;
  maxRetries?: number;
}): Promise<{
  ok: boolean;
  data?: T;
  error?: string;
  retries: number;
  usages: RawUsage[];
}> {
  const maxRetries = opts.maxRetries ?? 1;
  const usages: RawUsage[] = [];
  let currentPrompt = opts.prompt;
  let lastError = 'unknown_schema_error';

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await opts.callLlm({ system: opts.system, prompt: currentPrompt });
    usages.push(res.usage);
    const extracted = extractJsonObject(res.text);
    try {
      const parsedJson: unknown = JSON.parse(extracted);
      const validated = opts.schema.safeParse(parsedJson);
      if (validated.success) {
        return { ok: true, data: validated.data, retries: attempt, usages };
      }
      lastError = validated.error.issues.map((i) => i.path.join('.') + ': ' + i.message).join('; ');
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }

    if (attempt < maxRetries) {
      currentPrompt =
        opts.prompt +
        '\n\nПОПЕРЕДНЯ ВІДПОВІДЬ НЕ ПРОЙШЛА ВАЛІДАЦІЮ JSON/ZOD: ' +
        lastError +
        '\nПоверни ЛИШЕ валідний JSON-обʼєкт за схемою без пояснень.';
    }
  }

  return { ok: false, error: 'schema_validation_failed: ' + lastError, retries: maxRetries, usages };
}
