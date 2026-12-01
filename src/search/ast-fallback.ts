import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import type { AstCallEdge, AstGraphResult, AstSymbolDef } from './ast-graph.js';

function walkPyFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === '__pycache__' || entry.name === 'tests') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkPyFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.py')) out.push(full);
  }
  return out.sort();
}

export function buildPythonAstGraphTsFallback(rootDir: string): AstGraphResult {
  if (!existsSync(rootDir)) {
    return { ok: false, defs: [], edges: [], error: `Директорію не знайдено: ${rootDir}` };
  }
  const defs: AstSymbolDef[] = [];
  const rawCalls: Array<{ callerFile: string; callerSymbol: string; callerLine: number; calleeName: string }> = [];
  const importsByFile = new Map<string, Map<string, { mod: string; orig: string }>>();

  for (const full of walkPyFiles(rootDir)) {
    const rel = relative(rootDir, full).replace(/\\/g, '/');
    const raw = readFileSync(full, 'utf8');
    const lines = raw.split(/\r?\n/);
    const impMap = new Map<string, { mod: string; orig: string }>();
    importsByFile.set(rel, impMap);

    const parseNames = (chunk: string, mod: string) => {
      for (const part of chunk.replace(/#[^\r\n]*/g, '').replace(/[()]/g, '').split(',')) {
        const clean = part.trim();
        if (!clean) continue;
        const asMatch = clean.match(/^(\w+)\s+as\s+(\w+)$/);
        if (asMatch) impMap.set(asMatch[2], { mod, orig: asMatch[1] });
        else if (/^\w+$/.test(clean)) impMap.set(clean, { mod, orig: clean });
      }
    };
    for (const m of raw.matchAll(/^\s*from\s+([\w.]+)\s+import\s+\(([\s\S]*?)\)/gm)) parseNames(m[2], m[1]);
    for (const m of raw.matchAll(/^\s*from\s+([\w.]+)\s+import\s+([^\r\n(]+)$/gm)) parseNames(m[2], m[1]);

    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^(?:async\s+)?(def|class)\s+([A-Za-z_]\w*)\b/);
      if (!m) continue;
      const kind: 'function' | 'class' = m[1] === 'class' ? 'class' : 'function';

      let sigEnd = i;
      let depth = 0;
      let headerColonPos = -1;
      for (let k = i; k < lines.length; k++) {
        const code = (lines[k] ?? '').split('#')[0] ?? '';
        for (let c = 0; c < code.length; c++) {
          if (code[c] === '(') depth += 1;
          else if (code[c] === ')' && depth > 0) depth -= 1;
          else if (code[c] === ':' && depth === 0) {
            sigEnd = k;
            headerColonPos = c;
            break;
          }
        }
        if (headerColonPos >= 0) break;
      }

      let end = sigEnd + 1;
      for (let j = sigEnd + 1; j < lines.length; j++) {
        const l = lines[j];
        if (!l.trim() || l.trimStart().startsWith('#')) continue;
        if (!/^\s/.test(l)) break;
        end = j + 1;
      }

      defs.push({ file: rel, symbol: m[2], kind, startLine: i + 1, endLine: end });
      for (let ln = sigEnd + 1; ln <= end; ln++) {
        let codeOnly = (lines[ln - 1] ?? '').split('#')[0] ?? '';
        if (ln === sigEnd + 1) codeOnly = headerColonPos >= 0 ? codeOnly.slice(headerColonPos + 1) : '';
        for (const cm of codeOnly.matchAll(/\b([A-Za-z_]\w*)\s*\(/g)) {
          rawCalls.push({ callerFile: rel, callerSymbol: m[2], callerLine: ln, calleeName: cm[1] });
        }
      }
    }
  }

  const defsBySymbol = new Map<string, AstSymbolDef[]>();
  for (const d of defs) defsBySymbol.set(d.symbol, [...(defsBySymbol.get(d.symbol) ?? []), d]);

  const edges: AstCallEdge[] = [];
  const seen = new Set<string>();
  for (const c of rawCalls) {
    const imp = importsByFile.get(c.callerFile)?.get(c.calleeName);
    const candidates = defsBySymbol.get(imp ? imp.orig : c.calleeName);
    if (!candidates?.length) continue;
    const tail = imp ? `${imp.mod.split('.').pop()}.py` : '';
    const target =
      (tail ? candidates.find((cand) => cand.file.endsWith(tail)) : undefined) ??
      candidates.find((cand) => cand.file === c.callerFile) ??
      candidates[0];
    if (target.file === c.callerFile && target.symbol === c.callerSymbol) continue;
    const key = `${c.callerFile}:${c.callerSymbol}:${c.callerLine}->${target.file}:${target.symbol}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({
      callerFile: c.callerFile, callerSymbol: c.callerSymbol, callerLine: c.callerLine,
      calleeSymbol: target.symbol, targetFile: target.file, targetLine: target.startLine,
    });
  }
  return { ok: true, defs, edges };
}
