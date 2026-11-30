# Журнал архітектурних рішень (ADR)

## ADR-01 · Окремий репозиторій курсової
- **Рішення:** створено окремий публічний репозиторій `ArtuR188/refactor-agent-coursework`, не змінюючи дипломний `ArtuR188/code-refactoring-benchmark`.
- **Альтернатива:** обʼєднати обидві роботи в `code-refactoring-benchmark`.
- **Причина:** `code-refactoring-benchmark` закріплений за дипломною (Python 3.13, `FAISS`, `KuzuDB`, 45 прогонів). Окремий репозиторій уникає конфлікту стеків і дотримується дерева курсової.

## ADR-02 · Перенесення патернів із `Agent-Engineering`
- **Джерело:** `ArtuR188/Agent-Engineering`, коміт [`eed7e2b`](https://github.com/ArtuR188/Agent-Engineering/commit/eed7e2b81414198a51e3247a436e5b452a09cdbe) (Лабораторні 1–3, листопад 2026).
- **Перенесено та адаптовано:**
  1. `src/models.ts` — реєстр ролей із різними родинами моделей для виконавця й верифікатора (`google` vs `ollama`).
  2. `src/cost.ts` — збереження `null` для неповідомлених полів `usage`, метрика `tokensPerPassed`, окрема прайсова оцінка при `$0`.
  3. `src/search/{bm25,hybrid}.ts` — BM25 + RRF (`k=60`), адаптовано під Python-чанки (`def`/`class`, `snake_case`) та поєднано з `src/search/ast-graph.ts`.
  4. `src/agent-loop/loop.ts` та `src/structured/verifier.ts` — бюджетні зупинки й `isBlocked` (блокує `fail` та `unknown`).

## ADR-03 · Зміни обсягу щодо чернетки вступу Л1 (`docs/lab1/intro-draft.md`)
1. **`unittest` замість `pytest`:** локально встановлено Python 3.14.2 без `pytest`; stdlib `unittest` працює без зовнішніх pip-залежностей і в GitHub Actions.
2. **Локальний 3-грамний вектор + BM25 RRF замість `ChromaDB`:** `ChromaDB` падає з нативним access violation на Windows; локальний вектор забезпечує `$0` офлайн-тести CI (обмеження зафіксовано в `docs/limits.md`).
3. **Read-only планування замість автозапису в код:** агент формує верифікований план із цитатами `file:line`, фінальне застосування патчу лишається за людиною.

## ADR-04 · Прямий стрімінг Ollama (`/api/chat`) замість `ollama-ai-provider-v2`
- **Рішення:** у `src/index.ts` для `ollama:qwen3:4b` використано `fetch('/api/chat')` із `stream: true`, `think: false`, `format: "json"`, `num_ctx: 4096` (верифікатор — `2048`) і `AbortSignal.timeout`.
- **Причина:** нестрімінговий `ollama-ai-provider-v2` падав із `HeadersTimeoutError` (3 × 5 хв) і обрізав контекст без `num_ctx`.

## ADR-05 · Модель `gemini-3.5-flash-lite` замість `gemini-2.5-flash`
- **Причина:** 2026-11-29 Google API повернув для `gemini-2.5-flash` помилку «no longer available to new users». `gemini-3.5-flash-lite` пройшла preflight і дала `10/10` валідних Zod-структур.

## ADR-06 · Інтеграція Лаб. 4 і веб-продукту без міграції на Next.js
- **Рішення:** додано `src/memory/store.ts`, `src/hardening/{flags,budget,otel}.ts`, `api/*.ts`, `public/index.html` і `vercel.json` поверх чинного TypeScript ESM-ядра.
- **Альтернатива:** переписати репозиторій на Next.js App Router.
- **Причина:** збережено чисту структуру курсової, нуль конфліктів із `vitest@5`/`eslint@9` і повну сумісність із Vercel Serverless.

## ADR-07 · Чистий TypeScript-фолбек AST і верифікація у веб-режимі
- **Рішення:** у `src/search/ast-graph.ts` додано фолбек `src/search/ast-fallback.ts` (паритет 11 визначень / 10 ребер на `orderflow` без бінарника `python`), а в `src/hardening/otel.ts` — автопідтримку `LANGFUSE_*` із `BigInt`-наносекундами та забороною полів `prompt`/`response_body`.
- **Обмеження:** на Vercel працює детермінований верифікатор цитат; крос-модельна `ollama:qwen3:4b` запускається локально в CLI.
