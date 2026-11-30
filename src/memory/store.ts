import { execSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export type MemoryKind = 'decision' | 'constraint' | 'outcome';

export interface MemoryEntry {
  readonly at: string;
  readonly kind: MemoryKind;
  readonly text: string;
  readonly sha: string;
  readonly paths: readonly string[];
  readonly source: string;
}

export interface MemoryValidation {
  readonly ok: boolean;
  readonly reason?: string;
}

const SECRET_ASSIGN_RE = /(?:api[_-]?key|secret|token|password)\s*[:=]\s*\S{8,}/i;
const KNOWN_SECRET_RE = /(?:AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{16,}|pk-lf-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{20,}|BEGIN [A-Z ]+ PRIVATE KEY)/;
const BASE64_SECRET_RE = /[A-Za-z0-9+/]{32,}={1,2}(?=\s|$)/;

export function validateMemoryEntry(entry: Pick<MemoryEntry, 'text' | 'paths'>): MemoryValidation {
  const text = entry.text.trim();
  if (!text) return { ok: false, reason: 'порожній текст запису' };
  if (text.length > 400) return { ok: false, reason: 'перевищено ліміт 400 символів' };
  if (entry.paths.length > 8) return { ok: false, reason: 'понад 8 шляхів у записі' };
  if (text.split(/\r?\n/).length > 3 || /```[\s\S]{120,}```/.test(text)) {
    return { ok: false, reason: 'схоже на цілий файл або великий фрагмент коду' };
  }
  if (SECRET_ASSIGN_RE.test(text) || KNOWN_SECRET_RE.test(text) || BASE64_SECRET_RE.test(text)) {
    return { ok: false, reason: 'схоже на ключ, токен або секрет' };
  }
  return { ok: true };
}

export function readMemory(filePath: string): MemoryEntry[] {
  if (!existsSync(filePath)) return [];
  const raw = readFileSync(filePath, 'utf8');
  const out: MemoryEntry[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    try {
      out.push(JSON.parse(t) as MemoryEntry);
    } catch {
      // пропускаємо пошкоджений рядок
    }
  }
  return out;
}

export function appendMemory(opts: {
  filePath: string;
  rejectLogPath: string;
  entry: MemoryEntry;
}): MemoryValidation {
  const check = validateMemoryEntry(opts.entry);
  if (!check.ok) {
    try {
      mkdirSync(dirname(opts.rejectLogPath), { recursive: true });
      const rec = {
        at: new Date().toISOString(),
        kind: opts.entry.kind,
        reason: check.reason,
        preview: opts.entry.text.slice(0, 60),
      };
      appendFileSync(opts.rejectLogPath, `${JSON.stringify(rec)}\n`, 'utf8');
    } catch {
      // read-only FS у serverless
    }
    return check;
  }
  mkdirSync(dirname(opts.filePath), { recursive: true });
  appendFileSync(opts.filePath, `${JSON.stringify(opts.entry)}\n`, 'utf8');
  return check;
}

function getChangedPathsSince(sha: string, rootDir: string): Set<string> | null {
  if (!/^[0-9a-f]{7,40}$/i.test(sha)) return null;
  try {
    const out = execSync(`git diff --name-only ${sha} HEAD`, {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return new Set(out.split(/\r?\n/).map((s) => s.trim().replace(/\\/g, '/')).filter(Boolean));
  } catch {
    return null;
  }
}

export function filterFreshMemory(
  entries: readonly MemoryEntry[],
  opts: { rootDir: string; currentSha?: string; changedPathsBySha?: ReadonlyMap<string, ReadonlySet<string>> },
): { fresh: MemoryEntry[]; staleCount: number } {
  const fresh: MemoryEntry[] = [];
  let staleCount = 0;
  const diffCache = new Map<string, Set<string> | null>();

  for (const entry of entries) {
    const missing = entry.paths.some((p) => !existsSync(resolve(opts.rootDir, p)));
    if (missing) {
      staleCount += 1;
      continue;
    }
    let changed: ReadonlySet<string> | null = opts.changedPathsBySha?.get(entry.sha) ?? null;
    if (!changed && opts.currentSha && opts.currentSha !== entry.sha) {
      if (!diffCache.has(entry.sha)) diffCache.set(entry.sha, getChangedPathsSince(entry.sha, opts.rootDir));
      changed = diffCache.get(entry.sha) ?? null;
    }
    const touched = changed ? entry.paths.some((p) => changed.has(p.replace(/\\/g, '/'))) : false;
    if (touched) {
      staleCount += 1;
    } else {
      fresh.push(entry);
    }
  }
  return { fresh, staleCount };
}

export function formatMemoryForPrompt(entries: readonly MemoryEntry[], maxBytes = 1800): string {
  const ordered = [...entries].sort((a, b) => b.at.localeCompare(a.at));
  const lines: string[] = [];
  let bytes = 0;
  for (const e of ordered) {
    const line = `- [${e.kind}] ${e.text} (${e.paths.join(', ')})`;
    const len = Buffer.byteLength(line, 'utf8') + 1;
    if (bytes + len > maxBytes) break;
    lines.push(line);
    bytes += len;
  }
  return lines.join('\n');
}
