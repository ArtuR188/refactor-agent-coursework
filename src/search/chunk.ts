import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

export interface CodeChunk {
  readonly id: string;
  readonly file: string;
  readonly symbol: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly text: string;
  readonly citation: string;
}

export function listPythonFiles(rootDir: string): string[] {
  const result: string[] = [];
  if (!existsSync(rootDir)) return result;

  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (entry === '__pycache__' || entry === 'tests' || entry.startsWith('.')) continue;
      const full = join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
      } else if (entry.endsWith('.py')) {
        result.push(full);
      }
    }
  };
  walk(rootDir);
  return result.sort();
}

export function chunkPythonCodebase(rootDir: string): CodeChunk[] {
  const files = listPythonFiles(rootDir);
  const chunks: CodeChunk[] = [];

  for (const fullPath of files) {
    const rel = relative(rootDir, fullPath).replace(/\\/g, '/');
    const lines = readFileSync(fullPath, 'utf8').split(/\r?\n/);

    // Розбиваємо за верхньорівневими def / class, зберігаючи імпорти й константи як окремий заголовок
    const boundaries: Array<{ line: number; symbol: string }> = [];
    for (let i = 0; i < lines.length; i++) {
      const m = /^(def|class)\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(lines[i]);
      if (m) {
        boundaries.push({ line: i + 1, symbol: m[2] });
      }
    }

    if (boundaries.length === 0) {
      const end = Math.max(1, lines.length);
      chunks.push({
        id: `${rel}:1-${end}`,
        file: rel,
        symbol: '<module>',
        startLine: 1,
        endLine: end,
        text: lines.join('\n'),
        citation: `${rel}:1-${end}`,
      });
      continue;
    }

    if (boundaries[0].line > 1) {
      const headerEnd = boundaries[0].line - 1;
      const headerText = lines.slice(0, headerEnd).join('\n').trim();
      if (headerText.length > 0) {
        chunks.push({
          id: `${rel}:1-${headerEnd}`,
          file: rel,
          symbol: '<header>',
          startLine: 1,
          endLine: headerEnd,
          text: lines.slice(0, headerEnd).join('\n'),
          citation: `${rel}:1-${headerEnd}`,
        });
      }
    }

    for (let b = 0; b < boundaries.length; b++) {
      const start = boundaries[b].line;
      const end = b + 1 < boundaries.length ? boundaries[b + 1].line - 1 : lines.length;
      const text = lines.slice(start - 1, end).join('\n').trimEnd();
      chunks.push({
        id: `${rel}:${start}-${end}`,
        file: rel,
        symbol: boundaries[b].symbol,
        startLine: start,
        endLine: end,
        text,
        citation: `${rel}:${start}-${end}`,
      });
    }
  }

  return chunks;
}

/** Токенізація з розбиттям snake_case і camelCase для точного пошуку по коду та запитах. */
export function tokenizeCode(text: string): string[] {
  const raw = text.split(/[^\p{L}\p{N}_]+/u).filter((t) => t.length > 0);
  const out: string[] = [];
  for (const token of raw) {
    const lower = token.toLowerCase();
    out.push(lower);
    if (lower.includes('_')) {
      for (const part of lower.split('_')) {
        if (part.length >= 2) out.push(part);
      }
    }
  }
  return out;
}
