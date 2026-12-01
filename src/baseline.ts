import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { relative } from 'node:path';

import type { RawUsage } from './cost.js';
import { listPythonFiles, tokenizeCode } from './search/chunk.js';
import type { LlmCallFn } from './structured/schema.js';

export interface BaselineResult {
  readonly text: string;
  readonly matchedFiles: readonly string[];
  readonly usage: RawUsage;
  readonly durationMs: number;
}

/** Простий grep за підрядками без RAG, AST-графа і циклу — база для порівняння ефективності. */
export function runBaselineGrep(rootDir: string, query: string): { matchedFiles: string[]; excerpt: string } {
  const keywords = tokenizeCode(query).filter((t) => t.length >= 4);
  const files = listPythonFiles(rootDir);
  const matchedFiles: string[] = [];
  const snippets: string[] = [];

  for (const full of files) {
    const rel = relative(rootDir, full).replace(/\\/g, '/');
    const content = readFileSync(full, 'utf8');
    const lower = content.toLowerCase();
    const hitLines = content
      .split(/\r?\n/)
      .map((line, i) => ({ line, num: i + 1 }))
      .filter(({ line }) => keywords.some((k) => line.toLowerCase().includes(k)));

    if (hitLines.length > 0 && lower.length > 0) {
      matchedFiles.push(rel);
      snippets.push(rel + ':\n' + hitLines.slice(0, 4).map((h) => '  L' + h.num + ': ' + h.line).join('\n'));
    }
  }

  return { matchedFiles: matchedFiles.slice(0, 2), excerpt: snippets.slice(0, 2).join('\n\n') };
}

export async function runBaselineSingleCall(opts: {
  rootDir: string;
  query: string;
  callLlm: LlmCallFn;
}): Promise<BaselineResult> {
  const t0 = performance.now();
  const grep = runBaselineGrep(opts.rootDir, opts.query);
  const out = await opts.callLlm({
    system: 'Дай коротку відповідь українською на питання про Python-код. Назви зачеплені файли.',
    prompt: 'Запит: ' + opts.query + '\n\nЗнайдені рядки (grep):\n' + (grep.excerpt || '(нічого не знайдено)'),
  });
  return {
    text: out.text,
    matchedFiles: grep.matchedFiles,
    usage: out.usage,
    durationMs: Math.round(performance.now() - t0),
  };
}
