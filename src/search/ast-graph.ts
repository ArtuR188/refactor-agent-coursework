import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

export interface AstSymbolDef {
  readonly file: string;
  readonly symbol: string;
  readonly kind: 'function' | 'class';
  readonly startLine: number;
  readonly endLine: number;
}

export interface AstCallEdge {
  readonly callerFile: string;
  readonly callerSymbol: string;
  readonly callerLine: number;
  readonly calleeSymbol: string;
  readonly targetFile: string;
  readonly targetLine: number;
}

export interface AstGraphResult {
  readonly ok: boolean;
  readonly defs: readonly AstSymbolDef[];
  readonly edges: readonly AstCallEdge[];
  readonly error?: string;
}

const PY_AST_SCRIPT = `
import ast, json, os, sys

root = os.path.abspath(sys.argv[1])
defs = []
raw_calls = []
imports_by_file = {}

for dirpath, dirnames, filenames in os.walk(root):
    dirnames[:] = [d for d in dirnames if d not in ("__pycache__", "tests") and not d.startswith(".")]
    for fn in sorted(filenames):
        if not fn.endswith(".py"):
            continue
        full = os.path.join(dirpath, fn)
        rel = os.path.relpath(full, root).replace(os.sep, "/")
        with open(full, "r", encoding="utf-8") as f:
            src = f.read()
        tree = ast.parse(src, filename=rel)
        imports_by_file[rel] = {}
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom) and node.module:
                for alias in node.names:
                    local_name = alias.asname or alias.name
                    imports_by_file[rel][local_name] = (node.module, alias.name)
        for node in tree.body:
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                kind = "class" if isinstance(node, ast.ClassDef) else "function"
                defs.append({
                    "file": rel,
                    "symbol": node.name,
                    "kind": kind,
                    "startLine": node.lineno,
                    "endLine": getattr(node, "end_lineno", node.lineno),
                })
                for sub in ast.walk(node):
                    if isinstance(sub, ast.Call):
                        callee = None
                        if isinstance(sub.func, ast.Name):
                            callee = sub.func.id
                        elif isinstance(sub.func, ast.Attribute):
                            callee = sub.func.attr
                        if callee:
                            raw_calls.append({
                                "callerFile": rel,
                                "callerSymbol": node.name,
                                "callerLine": sub.lineno,
                                "calleeName": callee,
                            })

defs_by_symbol = {}
for d in defs:
    defs_by_symbol.setdefault(d["symbol"], []).append(d)

edges = []
seen = set()
for c in raw_calls:
    imp = imports_by_file.get(c["callerFile"], {}).get(c["calleeName"])
    orig_name = imp[1] if imp else c["calleeName"]
    candidates = defs_by_symbol.get(orig_name, [])
    if not candidates:
        continue
    target = None
    if imp:
        mod_tail = imp[0].split(".")[-1] + ".py"
        for cand in candidates:
            if cand["file"].endswith(mod_tail):
                target = cand
                break
    if target is None:
        same_file = [cand for cand in candidates if cand["file"] == c["callerFile"]]
        target = same_file[0] if same_file else candidates[0]
    if target["file"] == c["callerFile"] and target["symbol"] == c["callerSymbol"]:
        continue
    key = (c["callerFile"], c["callerSymbol"], c["callerLine"], target["file"], target["symbol"])
    if key in seen:
        continue
    seen.add(key)
    edges.append({
        "callerFile": c["callerFile"],
        "callerSymbol": c["callerSymbol"],
        "callerLine": c["callerLine"],
        "calleeSymbol": target["symbol"],
        "targetFile": target["file"],
        "targetLine": target["startLine"],
    })

print(json.dumps({"defs": defs, "edges": edges}, ensure_ascii=True))
`;

export function buildPythonAstGraph(rootDir: string): AstGraphResult {
  if (!existsSync(rootDir)) {
    return { ok: false, defs: [], edges: [], error: `Директорію не знайдено: ${rootDir}` };
  }
  const pyBin = process.env.PYTHON_BIN || 'python';
  try {
    const stdout = execFileSync(pyBin, ['-c', PY_AST_SCRIPT, rootDir], {
      encoding: 'utf8',
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const parsed = JSON.parse(stdout) as { defs: AstSymbolDef[]; edges: AstCallEdge[] };
    return { ok: true, defs: parsed.defs, edges: parsed.edges };
  } catch (err) {
    return {
      ok: false,
      defs: [],
      edges: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
