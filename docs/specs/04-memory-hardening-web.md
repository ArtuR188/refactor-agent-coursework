# Специфікація: Памʼять харнеса, продакшн-захист і веб-інтерфейс (Лаб. 4)

## 1. Задача і користувач
Розробник або викладач відкриває веб-інтерфейс RefactorAgent Studio у браузері, обирає задачу рефакторингу та стратегію контексту (`hybrid+ast` / `hybrid` / `ast` / `baseline`), бачить результат із цитатами коду `orderflow`, активні записи памʼяті та статус продакшн-запобіжників (`/api/ready`).

## 2. Вимірювані цілі
- `GET /api/health` та `GET /api/ready` віддають `200` у штатному стані й `503` при вичерпаному бюджеті або збої сховища прапорців.
- Вимикач без редеплою блокує `POST /api/refactor` кодом `503 agent_disabled`; добова стеля — кодом `429 budget_exhausted`.
- Детермінований фільтр памʼяті (`POST /api/memory`) відхиляє секрети й файли понад ліміт кодом `422`; перевірка застарілості відсіює записи зі зміненими/видаленими шляхами.
- OTLP/HTTP-експорт у Langfuse працює без запису сирих текстів `Input`/`Output` (`telemetry.record_inputs=false`).
- Чистий TypeScript-фолбек AST (`src/search/ast-fallback.ts`) дає паритет `11/11` визначень і `10/10` ребер на `data/sample` без бінарника `python` у Vercel Serverless.

## 3. Обсяг
`src/memory/store.ts`, `src/hardening/{flags,budget,otel}.ts`, `src/search/ast-fallback.ts`, `src/web/handlers.ts`, `api/*.ts`, `public/index.html`, `vercel.json`, `docs/memory/store.jsonl`, `docs/traces/lab4-guardrails.json`.

## 4. Обмеження
У хмарному веб-режимі на Vercel недоступна локальна Ollama (`qwen3:4b`), тому веб-API виконує детерміновану перевірку цитат, а повний крос-модельний верифікатор лишається в CLI (`npm run demo -- --profile cloud --verify`).
