import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

import { searchCodebase, type SearchMode } from '../search/hybrid.js';

export type ToolName = 'queryCodeContext' | 'readCodeFile' | 'runPythonTests';

export interface ToolResult {
  readonly ok: boolean;
  readonly tool: ToolName;
  readonly data?: unknown;
  readonly error?: string;
}

const SECRET_FILE_RE = /(^|\/)(\.env(\..+)?|.*\.(pem|key))$/i;

export function assertNotTestWrite(relPath: string): void {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (norm.startsWith('tests/') || norm.includes('/tests/') || norm.startsWith('data/sample/tests/')) {
    throw new Error('Запис у теку тестів заборонено політикою read-only: ' + relPath);
  }
}

export function readCodeFile(rootDir: string, relPath: string): ToolResult {
  const rootAbs = resolve(rootDir);
  const targetAbs = resolve(rootAbs, relPath);
  const rel = relative(rootAbs, targetAbs).replace(/\\/g, '/');

  if (rel.startsWith('..') || rel.includes('../')) {
    return { ok: false, tool: 'readCodeFile', error: 'Заборонений вихід за межі rootDir: ' + relPath };
  }
  if (SECRET_FILE_RE.test(rel)) {
    return { ok: false, tool: 'readCodeFile', error: 'Читання файлів секретів заборонено: ' + relPath };
  }
  if (!existsSync(targetAbs)) {
    return { ok: false, tool: 'readCodeFile', error: 'Файл не знайдено: ' + relPath };
  }
  const raw = readFileSync(targetAbs, 'utf8');
  const lines = raw.split(/\r?\n/);
  const numbered = lines.map((line, i) => String(i + 1) + ': ' + line).join('\n');
  return {
    ok: true,
    tool: 'readCodeFile',
    data: { file: rel, totalLines: lines.length, content: numbered },
  };
}

export function runPythonTests(rootDir: string): ToolResult {
  const testsDir = resolve(rootDir, 'tests');
  if (!existsSync(testsDir)) {
    return { ok: false, tool: 'runPythonTests', error: 'Теку тестів не знайдено: ' + testsDir };
  }
  const pyBin = process.env.PYTHON_BIN || 'python';
  try {
    const out = execFileSync(
      pyBin,
      ['-m', 'unittest', 'discover', '-s', testsDir, '-p', 'test_*.py'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    return { ok: true, tool: 'runPythonTests', data: { passed: true, output: out.trim() || 'OK' } };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, tool: 'runPythonTests', error: 'Тести Python впали: ' + msg };
  }
}

export function executeTool(
  tool: ToolName,
  args: Record<string, unknown>,
  rootDir: string,
  defaultSearchMode: SearchMode = 'hybrid+ast',
): ToolResult {
  if (tool === 'readCodeFile') {
    const pathArg = typeof args.path === 'string' ? args.path : '';
    if (!pathArg) return { ok: false, tool, error: 'Відсутній обовʼязковий параметр path' };
    return readCodeFile(rootDir, pathArg);
  }

  if (tool === 'queryCodeContext') {
    const query = typeof args.query === 'string' ? args.query : '';
    if (!query) return { ok: false, tool, error: 'Відсутній обовʼязковий параметр query' };
    const rawMode = args.mode;
    const mode: SearchMode =
      rawMode === 'hybrid' || rawMode === 'ast' || rawMode === 'hybrid+ast' ? rawMode : defaultSearchMode;
    const topK = typeof args.topK === 'number' && args.topK > 0 ? Math.min(args.topK, 8) : 5;
    const res = searchCodebase({ query, rootDir, mode, topK });
    if (!res.ok) return { ok: false, tool, error: res.error ?? 'search_failed' };
    return {
      ok: true,
      tool,
      data: {
        mode: res.mode,
        citations: res.citations,
        astEdges: res.astEdges,
        hits: res.hits.map((h) => ({
          citation: h.chunk.citation,
          file: h.chunk.file,
          symbol: h.chunk.symbol,
          source: h.source,
          snippet: h.chunk.text,
        })),
      },
    };
  }

  if (tool === 'runPythonTests') {
    return runPythonTests(rootDir);
  }

  return { ok: false, tool, error: 'Невідомий інструмент' };
}
