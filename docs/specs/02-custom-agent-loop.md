# Специфікація: Власний агентний цикл із бюджетом і зупинкою

Автор: Артур Винокур · Дата: 2026-11-29 · Версія: v1
Компонент курсу: власний агентний цикл

## 1. Задача і користувач
Одноразовий виклик LLM часто пропускає залежний call-site або повертає невалідну структуру змін; потрібен керований багатокроковий цикл (пошук контексту → генерація плану/зміни → перевірка), який не може зациклитися й вичерпати квоту.

## 2. Вимірювані цілі
| # | Ціль | Число | Як міряється | Де зʼявиться число |
|---|---|---|---|---|
| G1 | Частка прогонів, завершених у межах `maxSteps <= 4` | ≥ 0.85 | `npm run evals` | `evals/report.md` |
| G2 | 100% зупинок при перевищенні `maxSteps` або `tokenBudget` | 100% | `tests/agent-loop.test.ts` + реальний прогін | `docs/traces/budget-stop.jsonl` |

## 3. Обсяг
- **Входить:** ручна реалізація циклу `runAgentLoop` без готових агентних фреймворків, облік `steps`, `toolCalls`, `retries`, `inputTokens`/`outputTokens`, жорстка зупинка за `maxSteps`, `tokenBudget` і `wallClockMs`, запис траси кожного прогону в JSONL.
- **Не входить (non-goals):** нескінченні фонові агенти, прямий доступ до shell без білого списку.

## 4. Контракт
- **Вхід:** `{ taskId: string; query: string; budget: { maxSteps: number; tokenBudget: number; wallClockMs: number }; profile: 'cloud' | 'local' }`
- **Вихід:** `{ status: 'completed' | 'refused' | 'stopped_budget' | 'failed'; stopReason?: string; steps: number; usage: UsageSummary; output: RefactorResult | null }`
- **Відмова:** при перевищенні будь-якої межі повертає `status: 'stopped_budget'` із точною причиною (`max_steps` | `token_budget` | `timeout`) і записує подію в `docs/traces/budget-stop.jsonl`.

## 5. Критерії приймання
| # | Критерій | Чим перевіряється |
|---|---|---|
| A1 | Цикл зупиняється рівно на `maxSteps` і фіксує причину | `tests/agent-loop.test.ts` |
| A2 | Цикл зупиняється при перевищенні `tokenBudget` | `tests/agent-loop.test.ts` |
| A3 | На запитах `unanswerable` та `injection` цикл повертає явну відмову без галюцинацій | `tests/agent-loop.test.ts` та `evals/report.md` |

## 6. Обмеження
Бюджет: $0 (Gemini Free Tier + локальна Ollama `qwen3:4b`). Мережа в CI: тести працюють на детермінованих стабах без мережі.

## 7. Ризики
| Ризик | Що робимо, якщо спрацює |
|---|---|
| Провайдер не повертає `usage` | Фіксуємо `null` («не повідомлено») і страхуємо цикл лімітом `maxSteps` та `wallClockMs` |

## 8. Що з цього робив агент
Реалізація циклу адаптована з `Agent-Engineering` (`eed7e2b`) з розширеним обліком бюджету й трасування (деталі — `docs/autonomy-log.md`, сесія 3).
