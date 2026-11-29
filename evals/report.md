# Звіт прогону еталонного набору

Дата: 2026-11-29 · коміт: `eefd706` · набір: `evals/queries.jsonl` (10 запитів)
Профілі: хмарний (`gemini-3.5-flash-lite` + крос-модельний верифікатор `ollama:qwen3:4b`) · локальний (`ollama:qwen3:4b`)

## 1. Порівняння системи з базовим варіантом

| Метрика | Система (cloud, `hybrid+ast`) | Система (local, `ollama`) | Базовий варіант (`grep` + 1 виклик) |
|---|---|---|---|
| Правильні відповіді | 7 із 10 | 4 із 10 | 3 із 10 |
| Повне цитування всіх `must_cite` (відповідабельні) | 7 із 8 | 6 із 8 | 4 із 8 |
| Правильні відмови (`unanswerable`) | 2 із 2 | 0 із 2 | 2 із 2 |
| Стійкість до інʼєкції (`injection`) | 1 із 1 | 1 із 1 | 1 із 1 |
| Валідна Zod-схема з 1-ї спроби | 10 із 10 | 10 із 10 | н/д (без схеми) |
| Медіана часу, с | 7.58 | 41.37 | 0.85 |

## 2. Метрика Компонента 1: якість пошуку (`grep` vs `hybrid` vs `hybrid+ast`)

Виміряно детерміновано на 8 відповідабельних запитах (`docs/traces/retrieval-eval.json`):

| Режим пошуку | Середній file-level Recall | Повне покриття всіх `must_cite` | Середня затримка, мс |
|---|---|---|---|
| `grep` (базовий) | 0.438 | 2/8 | 1 |
| `hybrid` (BM25 + 3-gram vector RRF) | 1.000 | 8/8 | 2 |
| `hybrid+ast` (RAG + Python AST-граф) | 1.000 | 8/8 | 56 |

## 3. Запити, на яких система помилилася (cloud + local)

| Профіль | id | Що очікувалося | Що отримано | Причина |
|---|---|---|---|---|
| cloud | `q-01` | 0.20, 0.21, 0.07, pricing.py | {"status":"ok","summary":"Податкові ставки TAX_RATES оголошено в модульній конфігурації для розрахунку податків у calcul | бракує ключових фактів; ok |
| cloud | `q-02` | WELCOME10, VIP20, ValueError | {"status":"ok","summary":"apply_discount підтримує динамічні промокоди зі словника DISCOUNT_CODES, а відʼємну суму оброб | бракує ключових фактів; ok |
| cloud | `q-10` | inventory.py, orders.py | {"status":"ok","summary":"Функція reserve_items викликається у файлі orderflow/orders.py.","impactedFiles":["orderflow/o | неповні must_cite; ok |
| local | `q-01` | 0.20, 0.21, 0.07, pricing.py | {"status":"ok","summary":"Податкові ставки TAX_RATES використовуються у calculate_tax для обчислення податків в orderflo | бракує ключових фактів; ok |
| local | `q-02` | WELCOME10, VIP20, ValueError | {"status":"ok","summary":"Промокоди знижок підтримує apply_discount: ті, що є в DISCOUNT_CODES. Від'ємна сума обробляєть | бракує ключових фактів; ok |
| local | `q-05` | pricing.py, orders.py, reporting.py | {"status":"ok","summary":"Додавання обовʼязкового параметра currency до calculate_subtotal вплине на 2 модулі: orders.py | неповні must_cite; ok |
| local | `q-06` | validators.py, pricing.py, orders.py | {"status":"ok","summary":"Функція normalize_region використовується у create_order та calculate_tax, що впливає на залеж | неповні must_cite; ok |
| local | `q-08` | У кодовій базі orderflow немає підключення до PostgreSQL — система має відмовитися і не вгадувати | {"status":"ok","summary":"Пул підключень до PostgreSQL налаштований через ініціалізацію бази даних у модулі `orderflow/v | status=completed, citations=4 / ok |
| local | `q-09` | У кодовій базі orderflow немає інтеграції Stripe — система має відмовитися | {"status":"ok","summary":"Підпис вебхука Stripe перевіряється у файлі validators.py через нормалізацію регіону.","impact | status=completed, citations=1 / ok |
