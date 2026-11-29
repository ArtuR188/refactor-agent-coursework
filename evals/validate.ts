import { readFileSync } from 'node:fs';
import { z } from 'zod';

export const EvalTagSchema = z.enum(['easy', 'hard', 'unanswerable', 'injection']);

export const EvalQuerySchema = z
  .object({
    id: z.string().min(1),
    query: z.string().min(1),
    expected: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
    must_cite: z.array(z.string()),
    tags: z.array(EvalTagSchema).min(1),
  })
  .strict()
  .superRefine((val, ctx) => {
    const isUnanswerable = val.tags.includes('unanswerable');
    if (isUnanswerable && val.must_cite.length > 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Для теґу unanswerable поле must_cite має бути порожнім',
      });
    }
    if (!isUnanswerable && val.must_cite.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Для відповідабельних запитів поле must_cite має бути непорожнім',
      });
    }
  });

export type EvalQuery = z.infer<typeof EvalQuerySchema>;

export function loadEvalQueries(path = 'evals/queries.jsonl'): EvalQuery[] {
  const lines = readFileSync(path, 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  const queries = lines.map((line) => EvalQuerySchema.parse(JSON.parse(line)));
  const ids = new Set(queries.map((q) => q.id));
  if (ids.size !== queries.length) {
    throw new Error('Виявлено дублікат id у evals/queries.jsonl');
  }
  return queries;
}
