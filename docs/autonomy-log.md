# Журнал автономності · курсова робота

Сесія = одна цілісна робота з агентом над однією задачею: від запуску до коміту або відмови.

## Мова артефактів
`AGENTS.md`, специфікації (`docs/specs/`), промпти й документація — українською мовою, щоб уникати розбіжностей між пояснювальною запискою, захистом і критеріями курсу.

## Підсумок за семестр (дописується після кожної сесії)

| Категорія | Скільки | Приклади (номери сесій) |
|---|---|---|
| **Делеговано** — агент зробив, я прийняв без змін | 2 | с. 3 (генерація офлайн-тестів циклу та схем), с. 5 (чернетка структури документів) |
| **Відхилено** — агент запропонував, я не взяв | 1 | с. 1 (відхилено злиття курсової в репозиторій дипломної `code-refactoring-benchmark`) |
| **Виправлено** — агент зробив, я переробив | 7 | с. 1 (`pytest`→`unittest`), с. 2 (8→6 тестів у `data/README.md`, локальний вектор), с. 3 (`budgetStopLogPath`), с. 4 (стрімінг Ollama `/api/chat`, `validRefusal`), с. 5 (звірка вузлів і чисел), с. 6 (TS-фолбек AST 11/10, `BigInt` OTLP, `/api/files`), с. 7 (фікс `500` ESM на Vercel, Upstash/OTLP, оформлення записки та PDF) |

Що я з цього зрозумів про межі делегування у своєму проєкті:
Агент швидко генерує каркас, специфікації й типові конфіги, але схильний змішувати контекст різних проєктів і припускати наявність зовнішніх пакетів (`pytest`, `chromadb`). Жорсткі межі у `AGENTS.md` та `opencode.json` плюс перевірка локальних версій до першого коміту економлять години налагодження.

## Сесія 1 · 2026-11-29

| Поле | Значення |
|---|---|
| Інструмент і модель | Gemini + Node.js CLI скрипти (перевірка локально на Node v24.22.0, Python 3.14.2) |
| Режим дозволів | Явний перелік у `opencode.json` (заборона запису в `data/sample/tests/` та `evals/queries.jsonl`, без `bypassPermissions`) |
| Задача | Ініціалізація окремого репозиторію курсової, `AGENTS.md`, синтетичного набору `data/sample/` і трьох специфікацій `docs/specs/` до початку кодування (`main`) |
| Що агент запропонував | Варіант працювати у репозиторії дипломної `code-refactoring-benchmark` та використовувати `pytest` |
| Що агент виконав | Згенерував конфіги проєкту, `AGENTS.md`, `opencode.json`, Python-пакет `data/sample/orderflow` з тестами `unittest`, CI-воркфлоу і три специфікації у `docs/specs/` |
| Категорія | виправлено / відхилено |
| Де і чому ви втрутилися | Відхилив роботу в `code-refactoring-benchmark`, щоб не ламати структуру бакалаврської дипломної; замінив `pytest` на вбудований `unittest`, оскільки на локальному Python 3.14 `pytest` не встановлений |
| Які докази прийняли | Успішний запуск `python -m unittest` (6 тестів, код 0), `npm run typecheck`, `npm run lint`, `npm test` |
| Посилання | Перший коміт ініціалізації на `main` |

## Сесія 2 · 2026-11-29

| Поле | Значення |
|---|---|
| Інструмент і модель | Gemini + Node.js CLI скрипти (Node v24.22.0, Python 3.14.2) |
| Режим дозволів | `opencode.json` (явний allowlist для `src/*` і `tests/*`, read-only для `data/sample/tests/`) |
| Задача | Реалізація `src/models.ts`, `src/cost.ts` і Компонента 1 `src/search/` (BM25 + векторний RRF + Python AST-граф залежностей) (`main`) |
| Що агент запропонував | Перенести реєстр моделей і облік токенів з `Agent-Engineering` (`eed7e2b`) та реалізувати гібридний пошук + Python `ast` граф |
| Що агент виконав | Створив `src/env.ts`, `src/models.ts`, `src/cost.ts`, `src/search/{chunk,bm25,vector,ast-graph,hybrid}.ts` і тести `tests/search.test.ts`, `tests/cost-models.test.ts` |
| Категорія | виправлено |
| Де і чому ви втрутилися | Виправлено фактичну неточність у `data/README.md` (6 тестів замість 8); обрано локальний проєкційний вектор у `src/search/vector.ts`, щоб офлайн-тести CI проходили без зовнішнього API ембедінгів |
| Які докази прийняли | `npm run typecheck`, `npm run lint`, `npm test` (7/7 тестів, зокрема перевірка AST-викликів `calculate_subtotal` у `orders.py` і `reporting.py`) |
| Посилання | Коміт реалізації Компонента 1 на `main` |

## Сесія 3 · 2026-11-29

| Поле | Значення |
|---|---|
| Інструмент і модель | Gemini + Node.js CLI скрипти (Node v24.22.0, Python 3.14.2) |
| Режим дозволів | `opencode.json` (allowlist `src/*`, `tests/*`, заборона запису в `data/sample/tests/` та `evals/queries.jsonl`) |
| Задача | Реалізація Компонента 2 (`src/agent-loop/loop.ts`), Компонента 3 (`src/structured/{schema,tools,verifier}.ts`), базового варіанта (`src/baseline.ts`), точки входу (`src/index.ts`) та офлайн-тестів (`main`) |
| Що агент запропонував | Власний цикл із бюджетом, Zod-парсинг із повтором, безпечні інструменти, крос-модельний верифікатор і офлайн E2E тести |
| Що агент виконав | Створив модулі Компонентів 2–3, `src/baseline.ts`, `src/index.ts` та 3 набори тестів (`structured`, `agent-loop`, `e2e`) |
| Категорія | виправлено / делеговано |
| Де і чому ви втрутилися | Додав очищення тегів `<think>` перед парсингом JSON для сумісності з локальною `qwen3:4b`, виніс `budgetStopLogPath` параметром для ізоляції тестів та перевірив відсутність `any` у TypeScript |
| Які докази прийняли | `npm run typecheck`, `npm run lint`, `npm test` (усі 6 тестових файлів зелені офлайн) |
| Посилання | Коміт реалізації Компонентів 2–3 та наскрізного сценарію на `main` |

## Сесія 4 · 2026-11-29

| Поле | Значення |
|---|---|
| Інструмент і модель | Gemini + живі прогони на `google:gemini-3.5-flash-lite` та `ollama:qwen3:4b` |
| Режим дозволів | `opencode.json` (заборона самовільної правки `evals/queries.jsonl` агентом; скрипт `evals/run.ts` лише читає набір і пише траси) |
| Задача | Створення еталонного набору `evals/queries.jsonl` (10 запитів), скрипта прогону `evals/run.ts`, генератора звітів `evals/generate-reports.ts` і живий прогін 3 конфігурацій + зупинки за бюджетом (`main`) |
| Що агент запропонував | Використати `gemini-2.5-flash` і `ollama-ai-provider-v2` без стрімінгу (`stream: false`) та `num_ctx: 2048` |
| Що агент виконав | Створив `evals/queries.jsonl`, `evals/validate.ts`, `evals/run.ts`, `evals/generate-reports.ts`, `tests/evals-schema.test.ts` та згенерував траси в `docs/traces/` |
| Категорія | виправлено |
| Де і чому ви втрутилися | 1) Замінено недоступну `gemini-2.5-flash` на `gemini-3.5-flash-lite`; 2) усунено `HeadersTimeoutError` в Ollama переходом на стрімінг `/api/chat` з `num_ctx: 4096` і компактним форматуванням контексту; 3) виявлено й виправлено баг підрахунку `validRefusal` у `evals/generate-reports.ts` (локальна модель дала `0/2` відмов, а не `2/2`) |
| Які докази прийняли | Реальні траси в `docs/traces/*.jsonl`, `evals/report.md` (хмара 7/10 vs локальна 4/10 vs базовий 3/10), `docs/cost.md`, `docs/traces/budget-stop.jsonl` (`token_budget` на 1444 токенах) |
| Посилання | Коміт evals, трас і звітів на `main` |

## Сесія 5 · 2026-11-29

| Поле | Значення |
|---|---|
| Інструмент і модель | Gemini + Node.js/PowerShell (перевірено на `e9615d3`) |
| Режим дозволів | `opencode.json` (`docs/*` дозволено, `data/sample/tests/*` та `evals/queries.jsonl` заборонено) |
| Задача | Формування `docs/architecture.md`, `docs/decisions.md`, `docs/results.md`, `docs/limits.md`, фінального `README.md`, Сесії 5 і пояснювальної записки `docs/zapyska.md` (`main`) |
| Що агент запропонував | Структуру архітектури, ADR (перенесення з `Agent-Engineering@eed7e2b` та зміни щодо Л1), звіт результатів, аналіз помилок і записку |
| Що агент виконав | Створив документи `docs/{architecture,decisions,results,limits,zapyska}.md`, оновив `README.md` і `docs/autonomy-log.md` |
| Категорія | виправлено / делеговано |
| Де і чому ви втрутилися | Перевірив відповідність кожного вузла архітектурної діаграми реальному символу в `src/` та звʼязав кожне число у звітах і записці з конкретним файлом і комітом (`e9615d3`) |
| Які докази прийняли | Перевірка символів у `src/`, проходження `typecheck`, `lint`, `17` тестів Vitest, `6` тестів `unittest` та чистий `git status` |
| Посилання | Фінальний коміт документації на `main` |

## Сесія 6 · 2026-11-30

| Поле | Значення |
|---|---|
| Інструмент і модель | Gemini + Node.js/PowerShell + живий виклик `google:gemini-3.5-flash-lite` та Langfuse OTLP |
| Режим дозволів | `opencode.json` (`src/*`, `api/*`, `public/*`, `docs/*` дозволено; `data/sample/tests/*` та `evals/queries.jsonl` недоторкані) |
| Задача | Інтеграція Лабораторної 4 (памʼять харнеса, вимикач, добовий бюджет, OTLP Langfuse) та веб-продукту **RefactorAgent Studio** під Vercel без міграції на Next.js (`main`) |
| Що агент запропонував | Додати Vercel Serverless API поверх наявного `src/`, `public/index.html` і `ast-graph.ts` без змін |
| Що агент виконав | Створив `src/memory/store.ts`, `src/hardening/{flags,budget,otel}.ts`, `src/search/ast-fallback.ts`, `src/web/handlers.ts`, `api/*.ts`, `public/index.html`, `vercel.json`, `scripts/{dev-server,verify-guardrails}.ts`, 14 нових тестів і оновив документацію |
| Категорія | виправлено |
| Де і чому ви втрутилися | 1) Виявлено залежність `ast-graph.ts` від бінарника `python`, що зламала б Vercel — додано TS-фолбек і виправлено парсинг багаторядкових сигнатур до паритету `11/10`; 2) усунуто переповнення `Number` у наносекундах OTLP через `BigInt` та додано автопідтримку `LANGFUSE_*`; 3) додано переглядач коду `orderflow` у UI (`/api/files`) |
| Які докази прийняли | `npm run typecheck`, `npm run lint`, `31/31` тестів Vitest (10 файлів), `docs/traces/lab4-guardrails.json` (`503`/`422`/`429` + живий `200` з Langfuse `traceId: 5cac61b79d70c06919b8124952d73f8a`, `exported: true`) |
| Посилання | Коміт інтеграції Лаб. 4 та веб-продукту на `main` |

## Сесія 7 · 2026-12-01

| Поле | Значення |
|---|---|
| Інструмент і модель | PowerShell + Vercel Runtime Logs + DevTools · Gemini (діагностика і скрипти патчів) |
| Режим дозволів | Ручний запуск після перевірки коду та логів; зміни лише в `api/`, `src/`, `vercel.json`, `README.md`, `docs/` |
| Задача | Усунення `HTTP 500` на Vercel, перевірка Upstash Redis і Langfuse OTLP, приведення `docs/zapyska.md` до всіх пунктів рубрики та експорт `docs/zapyska.pdf` (`main`) |
| Що агент запропонував | Додати явні `.js`-розширення для Node ESM і `includeFiles` у `vercel.json`, перезібрати `docs/zapyska.md` і експортувати PDF |
| Що агент виконав | Сформував патч `3387b3f`, генератор повної записки з файлів репозиторію та експортер `docs/zapyska.pdf` |
| Категорія | виправлено |
| Де і чому ви втрутилися | Зняв `500 FUNCTION_INVOCATION_FAILED` у DevTools і `ERR_MODULE_NOT_FOUND` у Vercel Logs; перевірив публічний `/api/ready` через `curl.exe` (`200 OK`, `budgetBackend: upstash`), живий `q-01` і фільтр секретів (`HTTP 422`); виправив номер групи на `AI-41`, перенумерацію підрозділів і форматування таблиць у PDF |
| Які докази прийняли | Деплой `EUpxBGD27` (`Ready Current`), `curl.exe /api/ready` (`200 OK`, `upstash`), живий `q-01` (`verdict: pass`, `traceId: 4bc571ffb5d4d5af4c10a94cc2728e70`, `exported: true`), `typecheck`, `lint`, `31/31` Vitest, `6/6` unittest, `docs/zapyska.pdf` |
| Посилання | Коміт `3387b3f` та фінальний коміт документації на `main` |
