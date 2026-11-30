# Архітектура системи RefactorAgent

Дата: 2026-11-29 · коміт вимірів: `e9615d3`

## 1. Діаграма компонентів (назви вузлів = модулі та функції в `src/`)

```text
[src/index.ts :: createAiSdkCaller]
          │
          ▼  (недовірений вхід: запит користувача + файли коду)
[src/agent-loop/loop.ts :: runAgentLoop]
   │  Крок 0 (Analyzer): детермінований збір контексту
   ├──────────────────────────────────────────────┐
   ▼                                              ▼
[src/search/hybrid.ts :: searchCodebase]   [src/structured/tools.ts :: executeTool]
   ├── src/search/chunk.ts                 ├── queryCodeContext
   ├── src/search/bm25.ts                  ├── readCodeFile (блокує ../ та .env)
   ├── src/search/vector.ts                └── runPythonTests (python -m unittest)
   └── src/search/ast-graph.ts (Python ast)
          │
          ▼
[src/models.ts :: createModelForRole] ──► [src/structured/schema.ts :: parseWithRetry]
   ├── cloud: google:gemini-3.5-flash-lite     (AgentActionSchema / RefactorResponseSchema)
   └── local: ollama:qwen3:4b                  (до 1 автоповтору при невалідному JSON)
          │
          ▼  (при action = "final")
[src/structured/verifier.ts :: verifyRefactorResponse]
   ├── checkCitationsDeterministic + заборона змін tests/
   └── крос-модельний верифікатор (ollama:qwen3:4b; isBlocked блокує fail/unknown)
          │
          ├── blocked = true  ──► повернення зауважень у runAgentLoop
          └── blocked = false ──► [src/cost.ts :: toTraceCostRecord] ──► JSON + docs/traces/
```

Базовий варіант без агента: `src/baseline.ts` (`runBaselineGrep`, `runBaselineSingleCall`).

## 2. Контракти модулів

| Модуль і функція (`src/`) | Вхід | Вихід | Форма відмови |
|---|---|---|---|
| `src/search/hybrid.ts` (`searchCodebase`) | `{ query, rootDir, mode: 'hybrid' \| 'ast' \| 'hybrid+ast', topK? }` | `CodeSearchResult` (`hits`, `astEdges`, `citations`, `latencyMs`) | `{ ok: false, error }` |
| `src/search/ast-graph.ts` (`buildPythonAstGraph`) | `rootDir: string` | `AstGraphResult` (`defs`, `edges`) | `{ ok: false, defs: [], edges: [], error }` |
| `src/agent-loop/loop.ts` (`runAgentLoop`) | `{ taskId, query, rootDir, searchMode, budget: LoopBudget, callLlm, verifierLlm? }` | `AgentLoopResult` (`status`, `stopReason`, `steps`, `usages`, `output`, `trace`) | `status: 'stopped_budget'` + рядок у `docs/traces/budget-stop.jsonl`, або `status: 'failed'` |
| `src/structured/schema.ts` (`parseWithRetry`) | `{ schema, callLlm, system, prompt, maxRetries? }` | `{ ok, data?, retries, usages }` | `{ ok: false, error: 'schema_validation_failed: ...' }` |
| `src/structured/tools.ts` (`executeTool`) | `(tool, args, rootDir, defaultSearchMode)` | `ToolResult` (`{ ok, tool, data?, error? }`) | Структурована помилка `{ ok: false, error }`; `assertNotTestWrite` блокує запис у `tests/` |
| `src/structured/verifier.ts` (`verifyRefactorResponse`) | `{ rootDir, query, response, evidenceCitations, verifierLlm? }` | `{ verdict, blocked, usages }` | `blocked: true` для всього, крім `pass` (`fail` і `unknown`) |
| `src/models.ts` (`createModelForRole`) | `(role, profile)` | `{ model, descriptor }` | Помилка конфігурації при відсутньому API-ключі для `cloud` |
| `src/cost.ts` (`toTraceCostRecord`) | `(base, usages)` | `TraceCostRecord` | Зберігає `null` («не повідомлено») замість `0` |

## 3. Межа недовіреного входу

Недовірені дані: запит користувача (`query`), вміст Python-файлів (`data/sample/`) і сирий вивід LLM.
- `src/structured/tools.ts`: перевірка канонічного шляху (`resolve` + `relative`), блокування `../`, `.env*`, `*.key`, `*.pem` та запису в `tests/`.
- `src/structured/schema.ts`: очищення `<think>`/fences і сувора Zod-валідація.
- `src/structured/verifier.ts`: детермінована перевірка існування кожного файлу й рядків цитати на диску до виклику крос-модельного верифікатора.

## 4. Бюджети й запобіжники

- `maxSteps` (3–4), `tokenBudget` (12 000–16 000), `wallClockMs` (90 000–150 000 мс) перевіряються перед кроком і після кроку в `runAgentLoop`.
- На HTTP-рівні стоїть `AbortSignal.timeout` у `src/index.ts`.
- Кожна зупинка за бюджетом логується в `docs/traces/budget-stop.jsonl`.

## 5. Компонент 4: Памʼять харнеса, продакшн-захист і веб-інтерфейс (Лаб. 4)
- `src/memory/store.ts` + `docs/memory/store.jsonl`: читання/валідація записів памʼяті, відхилення секретів і великих фрагментів (`422`), відсіювання застарілих фактів за `sha`/`paths` і підмішування свіжих обмежень у системний промпт.
- `src/hardening/flags.ts`: вимикач без редеплою (`GLOBAL_CONFIG`/`EDGE_CONFIG`, fail-closed `503` при збої сховища, локально `AGENT_ENABLED`).
- `src/hardening/budget.ts`: добова стеля запитів і токенів через Upstash Redis REST API (резервно — in-memory для локальних тестів), блокування кодом `429 budget_exhausted` і переведення `/api/ready` у `503`.
- `src/hardening/otel.ts`: експорт спанів OTLP/HTTP у Langfuse (`telemetry.record_inputs=false`, `telemetry.record_outputs=false`).
- `src/web/handlers.ts` + `api/{health,ready,samples,files,memory,refactor}.ts` + `public/index.html`: веб-продукт **RefactorAgent Studio** для Vercel і локальний сервер `npm run web`.
