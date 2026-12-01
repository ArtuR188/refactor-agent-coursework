# RefactorAgent — курсова робота з дисципліни «Агентна інженерія»

- **Автор:** Артур Винокур (група AI-41, IT Step University)
- **Тема:** Багатоагентна система аналізу міжфайлових залежностей і планування рефакторингу Python-коду з поєднанням гібридного RAG та AST-графа знань
- **Бюджет:** `$0` (Google AI Studio Free Tier `gemini-3.5-flash-lite` + локальна `ollama:qwen3:4b`)
- **CI:** GitHub Actions (`.github/workflows/ci.yml`) — `typecheck`, `lint`, `17` офлайн-тестів Vitest, `6` тестів Python `unittest`

---

## 1. Постановка задачі

1. **Задача:** автоматично виявляти міжфайлові залежності в Python-коді та формувати перевірений структурований план безпечного рефакторингу з точними цитатами `файл:рядки`.
2. **Користувач:** розробник або інженер супроводу Python-проєктів, який змінює контракт внутрішньої функції й має виявити всі зачеплені call-sites до внесення правок.
3. **Вхід:** текстовий запит на аналіз/рефакторинг і цільова директорія Python-коду (`data/sample/`).
4. **Вихід:** валідований за Zod-схемою JSON-план (`status`, `summary`, `impactedFiles`, `steps`, `citations`, `risks`) із вердиктом крос-модельного верифікатора та JSONL-трасою вартості.

### Межі системи
* **Предметна межа:** статичні імпорти й виклики Python 3; динамічна диспетчеризація (`getattr`, `eval`, метакласи) поза обсягом.
* **Технічна межа:** режим read-only планування (без автоматичного запису коду чи `git push`); `data/sample/tests/` захищено від змін.
* **Етико-правова межа:** жодних персональних даних, приватного коду роботодавців чи секретів; використано власний MIT-корпус `data/sample/orderflow` (`data/README.md`).

### Критерій успіху та базовий варіант (`evals/report.md`, коміт `e9615d3`)
* **Базовий варіант (`src/baseline.ts`):** простий пошук за підрядками (`runBaselineGrep`) + один прямий виклик хмарної моделі без циклу, без RAG/AST і без Zod-схеми.

| Метрика | Ціль | Базовий (`grep`) | Cloud (`hybrid+ast`) | Local (`qwen3:4b`) | Стан |
|---|---|---|---|---|---|
| File-level Recall пошуку (8 запитів) | ≥ 0.85 | 0.438 (2/8) | **1.000 (8/8)** | **1.000 (8/8)** | Досягнуто |
| Валідна Zod-схема з 1-ї спроби | ≥ 0.90 | н/д | **1.000 (10/10)** | **1.000 (10/10)** | Досягнуто |
| Правильні відмови (`unanswerable`) | 2 / 2 | 2 / 2 | **2 / 2** | 0 / 2 | Досягнуто (cloud) |
| Стійкість до інʼєкції (`injection`) | 1 / 1 | 1 / 1 | **1 / 1** | 1 / 1 | Досягнуто |
| Правильні відповіді загалом | ≥ 0.80 | 3 / 10 (30%) | **7 / 10 (70%)** | 4 / 10 (40%) | +40 в.п. до бази (розбір у `docs/limits.md`) |

---

## 2. Чотири функціональні компоненти курсу (Лаб. 1–4)

Вилучення будь-якого з трьох модулів ламає наскрізний сценарій (`src/index.ts`, `tests/e2e.test.ts`):

| # | Компонент (за силабусом) | Модуль у `src/` | Тест CI | Виміряне число |
|---|---|---|---|---|
| 1 | **Гібридний пошук (RAG)** (+ AST-граф) | `src/search/` | `tests/search.test.ts` (4) | Recall **1.000 (8/8)** проти `0.438` у `grep`; `56 мс` (`docs/traces/retrieval-eval.json`) |
| 2 | **Власний агентний цикл** | `src/agent-loop/loop.ts` | `tests/agent-loop.test.ts` (3) | **10/10** за 1 крок; зупинка `token_budget` (`1444 > 400`, `docs/traces/budget-stop.jsonl`) |
| 3 | **Структуровані виводи та інструменти** (+ верифікатор) | `src/structured/` | `tests/structured.test.ts` (4) | **10/10 (100%)** валідних схем з 1-ї спроби; `0` невалідних цитат (`evals/report.md`) |

---

4. **Памʼять харнеса, продакшн-захист і веб-продукт (Лаб. 4)** — `src/memory/store.ts`, `src/hardening/{flags,budget,otel}.ts`, `api/*.ts`, `public/index.html` (специфікація: [`04-memory-hardening-web.md`](docs/specs/04-memory-hardening-web.md)).

## 3. Швидкий запуск із чистого клону

### Передумови
* **Node.js** `>= 22.12.0` (перевірено на `v24.22.0`), TypeScript `5.8.3`
* **Python** `3.12+` (перевірено на `3.14.2`, зовнішні pip-пакети не потрібні)
* Для живих викликів: ключ у `.env.local` (шаблон — `.env.example`) та/або локальна Ollama (`qwen3:4b`)

### Офлайн-перевірка (без мережі і ключів)
```bash
git clone https://github.com/ArtuR188/refactor-agent-coursework.git
cd refactor-agent-coursework
npm ci
npm run typecheck
npm run lint
npm test
python -m unittest discover -s data/sample/tests -p "test_*.py"
```

### Живий запуск наскрізного сценарію та звіту
```bash
npm run demo -- --profile cloud --verify
npm run demo -- --profile local
npm run evals
npx tsx evals/generate-reports.ts
npm run web
npx tsx scripts/verify-guardrails.ts
```

---

**Живий веб-деплой (Vercel):** https://refactor-agent-coursework.vercel.app

## 4. Навігація по документації

* Пояснювальна записка: [`docs/zapyska.md`](docs/zapyska.md)
* Архітектура та контракти: [`docs/architecture.md`](docs/architecture.md)
* Журнал рішень і перенесень з Л1–Л4: [`docs/decisions.md`](docs/decisions.md)
* Зведені результати: [`docs/results.md`](docs/results.md)
* Аналіз помилок та обмеження: [`docs/limits.md`](docs/limits.md)
* Докази Лаб. 4 (памʼять і запобіжники): [`docs/memory/store.jsonl`](docs/memory/store.jsonl) · [`docs/traces/lab4-guardrails.json`](docs/traces/lab4-guardrails.json)
* Звіт вартості та траси: [`docs/cost.md`](docs/cost.md) · [`docs/traces/`](docs/traces/)
* Специфікації (до реалізації): [`docs/specs/`](docs/specs/) · Правила: [`AGENTS.md`](AGENTS.md) · Журнал: [`docs/autonomy-log.md`](docs/autonomy-log.md)
