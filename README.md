# LiqSentry

Production-ready liquidity health monitor for on-chain assets, powered by SoDEX, SoSoValue, and SoSoValue Indexes.

LiqSentry watches the configured SoDEX orderbook watchlist, enriches it with SoSoValue market flow, localized news context, SSI index-basket context, and macro calendar context, then turns everything into one Liquidity Gap Score from 0 to 100 every polling cycle.

The goal is to warn traders before liquidity gets thin enough to make an exit expensive, delayed, or impossible.

## What It Does

LiqSentry gives each watched asset a live liquidity health state:

- `Safe`: score is 40 or higher
- `Watch`: score is 20 to 39
- `Alert`: score is below 20

The Wave 3 dashboard includes:

- Live score cards for the active `LIQSENTRY_WATCHLIST`
- SoDEX orderbook depth display
- Bid and ask liquidity inside the near-mid safety band
- Spread health in basis points
- SoSoValue flow and news-sentiment signals
- SoSoValue Indexes / SSI basket context
- SoSoValue macro event calendar and history context
- Published score weights and thresholds
- Execution-quality validation using a configurable slippage test size
- Real score history from memory or PostgreSQL
- Alert history from memory or PostgreSQL
- Manual refresh, copyable API endpoint, and single-asset API view
- Separate dashboard pages for overview, execution validation, and market context
- Public `/api/scores` endpoint for the current score snapshot

## Why It Matters

SoDEX gives traders an on-chain orderbook trading experience, but traders still need early warning when the book starts getting thin. Thin liquidity can cause wide spreads, bad fills, and high slippage.

LiqSentry turns raw orderbook and market-intelligence data into a simple risk number that is easy to understand during a trade.

## Current Wave 3 Build

Wave 3 is the final production-ready pass: no static fixtures, configurable watchlists, live SoSoValue docs-aligned reads, macro context, durable storage fallbacks, and verified build/test/audit commands.

Built in this repo:

- Node.js + Next.js app using React and TypeScript
- Live SoDEX Spot REST reads from the testnet gateway
- Live SoSoValue OpenAPI reads using the required `x-soso-api-key` header
- Live SoSoValue Index module reads for SSI market and constituent context
- Live SoSoValue Macro module reads for event-calendar and event-history context
- Configurable SoSoValue news language through `SOSOVALUE_NEWS_LANGUAGE` (`zh` supports Simplified Chinese feeds)
- Configurable active asset watchlist through `LIQSENTRY_WATCHLIST`
- Liquidity Gap Score engine
- Score-model metadata with Wave 3 versioning, weights, thresholds, and validation settings
- Execution slippage/fill-quality validation against the live orderbook
- Dashboard UI with focused Overview, Execution, and Context pages
- Optional Redis latest-score cache
- Optional PostgreSQL latest-score, score-history, and alert-history storage
- Optional Telegram alert delivery
- Rate-limited forced refreshes, with optional refresh-token protection for production
- Background polling worker for production deployments
- Vercel Cron polling endpoint for serverless deployments
- API endpoints:
  - `GET /api/health`
  - `GET /api/scores`
  - `GET /api/score/{asset}`
  - `GET /api/alerts`
  - `GET /api/cron/poll`
- CLI score check:
  - `npm run score:once`
- Worker check:
  - `npm run poll:once`
- Score model validation:
  - `npm run validate:score`
- Reference Python formula:
  - `scripts/score_formula.py`

SoDEX orderbook responses include block metadata such as `blockHeight`, `blockTime`, bid levels, and ask levels. The Wave 3 app reads those live gateway responses and live SoSoValue OpenAPI modules, so the demo is using real upstream data rather than static fixtures.

## Final Wave 3 Verification

Latest local verification was completed on July 19, 2026.

Production deployment:

```text
https://liqsentry.vercel.app
```

Passing checks:

- `GET /api/health` returns `ok: true`
- `GET /api/health` returns the active `watchedAssets`
- `GET /api/scores` returns all active watched assets and `model.version: wave3.0`
- `GET /api/scores` includes live `macroContext` from SoSoValue Macro events/history
- `GET /api/score/BTC` returns the single-asset score payload plus `macroContext`
- `GET /api/alerts` returns the alert-history payload
- `GET /api/cron/poll` rejects unauthenticated requests with `401`
- SoDEX source is `live` for BTC, ETH, and SOL
- SoSoValue, SSI, and macro sources use live upstream reads with neutral/error/fallback states when SoSoValue is rate-limited or unavailable
- Recent persisted SoSoValue/SSI/macro context is reused as `fallback` during transient upstream errors, controlled by `SOSO_STALE_FALLBACK_MS`
- `npm run score:once` reads the saved `.env` file correctly
- `npm run poll:once` runs one production worker tick
- `npm run validate:score` passes deterministic score-model checks
- `npm run typecheck` passes
- `npm run build` passes
- `npm audit --audit-level=moderate` reports 0 vulnerabilities
- Production server smoke test passes on `http://127.0.0.1:3100`
- Rendered QA passes for `/`, `/execution`, and `/context` on desktop with no console errors or warnings
- Rendered QA passes for `/context` on mobile with no console errors, no warnings, and no horizontal overflow

Recent live score example:

| Asset | Current state | Data sources |
| ----- | ------------- | ------------ |
| BTC | Alert / Watch depending on current testnet depth | SoDEX live + SoSoValue live + SSI live |
| ETH | Alert / Watch depending on current testnet depth | SoDEX live + SoSoValue live + SSI live |
| SOL | Watch / Safe depending on current testnet depth | SoDEX live + SoSoValue live + SSI live |

Live values can change every refresh because they come from the SoDEX testnet orderbook and SoSoValue market endpoints.

## Demo Flow

Use this flow for the Wave 3 demo:

1. Start the app.

```bash
npm run dev -- -H 127.0.0.1 -p 3100
```

2. Open the dashboard.

```text
http://127.0.0.1:3100
```

3. Show the three score cards for BTC, ETH, and SOL.
4. Click an asset and show the focused pages:
   - Liquidity Gap Score
   - signal weights
   - SoDEX orderbook depth
   - execution slippage/fill-quality test
   - score thresholds and published model settings
   - real score history
   - durable alert log
   - SSI basket context
   - SoSoValue news context
   - SoSoValue macro calendar context
5. Open the API endpoint.

```text
http://127.0.0.1:3100/api/scores
```

6. Open the stable single-asset API endpoint.

```text
http://127.0.0.1:3100/api/score/BTC
```

7. Run the CLI proof.

```bash
npm run score:once
```

8. Run one worker tick.

```bash
npm run poll:once
```

## Data Flow

1. The app resolves the active `LIQSENTRY_WATCHLIST` and requests SoDEX orderbook and recent trade data for:
   - `vBTC_vUSDC`
   - `vETH_vUSDC`
   - `vSOL_vUSDC`
2. It requests SoSoValue market snapshots for the active symbols.
3. It requests SoSoValue hot news once per refresh window using `SOSOVALUE_NEWS_LANGUAGE` and filters that context locally.
4. It requests SoSoValue Index constituent and market-snapshot context for configured SSI tickers such as `ssimag7` and `ssilayer1`.
5. It requests SoSoValue Macro events and recent history for event names returned by the macro calendar.
6. It calculates the Liquidity Gap Score and a configurable execution slippage/fill test.
7. If SoSoValue market, SSI, or macro context has a transient error, it reuses recent persisted context inside `SOSO_STALE_FALLBACK_MS` and labels that source as `fallback`.
8. It writes the latest snapshot to Redis when `REDIS_URL`, Vercel `KV_URL`, or `UPSTASH_REDIS_URL` is configured, otherwise PostgreSQL when `DATABASE_URL` or Vercel-style `POSTGRES_URL` is configured, otherwise memory.
9. It writes score and alert history to PostgreSQL when `DATABASE_URL` or Vercel-style `POSTGRES_URL` is configured, otherwise memory.
10. The background worker can send Telegram alerts when `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` are configured.
11. Vercel Cron can call `/api/cron/poll` with `CRON_SECRET` to run the same refresh path on serverless deployments.
12. It returns the result to the dashboard, `/api/scores`, `/api/score/{asset}`, and `/api/alerts`.

## Score Formula

```text
Liquidity Gap Score =
  depth_ratio * 0.35
  + spread_health * 0.25
  + flow_direction * 0.25
  + news_sentiment * 0.15
```

Signals:

- Depth ratio: balanced bid and ask liquidity near the mid price
- Spread health: top-of-book spread in basis points
- Flow direction: SoSoValue market snapshot flow proxy from 24-hour turnover and price direction
- News sentiment: lightweight sentiment from recent SoSoValue hot-news context

Published thresholds:

| Status | Score | Meaning |
| ------ | ----- | ------- |
| Alert | 0-19 | Execution risk is high; liquidity is thin or one-sided. |
| Watch | 20-39 | Liquidity is usable but fragile; confirm spread and depth before sizing. |
| Safe | 40-100 | Orderbook and market context are healthy enough for normal monitoring. |

Wave 3 validation:

- The app estimates buy and sell slippage for `EXECUTION_TEST_NOTIONAL_USD`.
- Default test size is `$100,000`.
- Default slippage warning threshold is `35` bps.
- Default slippage alert threshold is `120` bps or an incomplete fill.
- `npm run validate:score` checks the thresholds and verifies that a deep book passes while a thin book fails.

## Tech Stack

- Next.js App Router
- React
- TypeScript
- Node.js
- SoDEX Spot REST API
- SoSoValue OpenAPI
- SoSoValue Indexes / SSI context
- SoSoValue Macro events and history context
- Redis-compatible cache through `ioredis`
- PostgreSQL through `pg`
- Telegram Bot API alerts

When `REDIS_URL` or `DATABASE_URL` is not set, the app uses memory fallback so local demos still work. Production deployments should configure `DATABASE_URL`; `REDIS_URL` is optional for a faster latest-score cache.

## Project Structure

```text
src/app/page.tsx                 Dashboard page
src/app/execution/page.tsx       Execution validation page
src/app/context/page.tsx         Market and alert context page
src/app/api/health/route.ts      Health endpoint
src/app/api/scores/route.ts      Score endpoint
src/app/api/cron/poll/route.ts   Vercel Cron polling endpoint
src/components/                  Dashboard UI components
src/lib/api-guard.ts             Public API refresh guardrails
src/lib/sodex.ts                 SoDEX REST client
src/lib/sosovalue.ts             SoSoValue OpenAPI, Index, Feed, and Macro client
src/lib/score.ts                 Liquidity Gap Score service
src/lib/model.ts                 Published score weights and thresholds
src/lib/execution.ts             Slippage and fill-quality validation
src/lib/storage.ts               Redis/PostgreSQL latest, history, and alert adapters with memory fallback
src/lib/alerts.ts                Telegram alert delivery
src/lib/history.ts               In-memory fallback history
scripts/score-once.ts            CLI score demo
scripts/poll-worker.ts           Background polling worker
scripts/validate-score-model.ts  Deterministic score-model validation
scripts/score_formula.py         Reference Python formula
```

## Environment

The local `.env` file is already set for the Wave 3 demo.

Required values:

```bash
SOSOVALUE_API_KEY=your_key_here
SOSOVALUE_BASE_URL=https://openapi.sosovalue.com/openapi/v1
SOSOVALUE_NEWS_LANGUAGE=en
SOSOVALUE_INDEX_TICKERS=ssimag7,ssilayer1
SOSOVALUE_MACRO_LOOKAHEAD_DAYS=14
SOSOVALUE_MACRO_HISTORY_LIMIT=6
SOSOVALUE_MACRO_HISTORY_EVENTS=3
SOSOVALUE_RATE_LIMIT_COOLDOWN_MS=60000
SOSOVALUE_MAX_REQUESTS_PER_MINUTE=18
LIQSENTRY_WATCHLIST=BTC,ETH,SOL
SODEX_ENV=testnet
POLL_INTERVAL_MS=30000
REQUEST_TIMEOUT_MS=8000
SODEX_ORDERBOOK_LIMIT=200
SCORE_CACHE_TTL_MS=60000
SCORE_HISTORY_LIMIT=288
ALERT_HISTORY_LIMIT=50
ALERT_COOLDOWN_MS=900000
EXECUTION_TEST_NOTIONAL_USD=100000
SLIPPAGE_WARN_BPS=35
SLIPPAGE_ALERT_BPS=120
FORCE_REFRESH_COOLDOWN_MS=15000
FORCE_REFRESH_MAX_PER_MINUTE=4
```

`.env` is ignored by git so the real API key is not committed.

Set `SOSOVALUE_NEWS_LANGUAGE=zh` for Simplified Chinese SoSoValue feed text. Other supported values from the current SoSoValue docs are `en`, `tc`, `ja`, `vi`, `es`, `pt`, `ru`, `tr`, and `fr`.

Optional production values:

```bash
REDIS_URL=redis://...
KV_URL=redis://...
UPSTASH_REDIS_URL=redis://...
DATABASE_URL=postgres://...
POSTGRES_URL=postgres://...
POSTGRES_PRISMA_URL=postgres://...
POSTGRES_URL_NON_POOLING=postgres://...
DATABASE_SSL=true
STORAGE_RETRY_MS=60000
SOSO_STALE_FALLBACK_MS=21600000
TELEGRAM_BOT_TOKEN=...
TELEGRAM_CHAT_ID=...
TELEGRAM_API_BASE_URL=https://api.telegram.org
LIQSENTRY_REFRESH_SECRET=...
CRON_SECRET=...
```

Keep all real secrets in `.env.local`, `.env`, or the deployment secret manager. Do not commit them.

## Run Locally

```bash
npm install
npm run dev -- -H 127.0.0.1 -p 3100
```

Open:

```text
http://127.0.0.1:3100
```

Useful checks:

```bash
npm run score:once
npm run poll:once
npm run validate:score
npm run typecheck
npm run build
npm audit --audit-level=moderate
```

Production worker:

```bash
npm run poll:worker
```

Vercel Cron:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3100/api/cron/poll
```

`vercel.json` schedules `/api/cron/poll` daily so the linked Vercel Hobby deployment can register the cron job. For a strict 30-second loop, run `npm run poll:worker` on a worker-capable host, or move the Vercel project to a plan that supports higher-frequency cron. For any separate worker, cron, or web process to share latest snapshots and durable alert history, configure `DATABASE_URL` or the Vercel/Supabase `POSTGRES_URL` variables. Add `REDIS_URL`, `KV_URL`, or `UPSTASH_REDIS_URL` when you also want a dedicated latest-score cache. Without those services, memory fallback is useful for single-process local checks and API-triggered refreshes.

## API

Health check:

```bash
curl http://127.0.0.1:3100/api/health
```

Current scores:

```bash
curl http://127.0.0.1:3100/api/scores
```

The score snapshot includes `macroContext` with SoSoValue macro `source`, upcoming `nextEvents`, recent `history`, and fallback/error detail.

Filter assets:

```bash
curl "http://127.0.0.1:3100/api/scores?assets=BTC,ETH"
```

Force a fresh score calculation:

```bash
curl "http://127.0.0.1:3100/api/scores?refresh=1"
```

In production, set `LIQSENTRY_REFRESH_SECRET` and pass it with
`x-liqsentry-refresh-token` or a bearer `Authorization` header. Forced refreshes
are rate-limited by `FORCE_REFRESH_COOLDOWN_MS` and
`FORCE_REFRESH_MAX_PER_MINUTE`.

Single-asset score:

```bash
curl http://127.0.0.1:3100/api/score/BTC
```

The single-asset endpoint returns the selected asset plus the same `model`, `storage`, and `macroContext` metadata as the full snapshot.

Alert history:

```bash
curl http://127.0.0.1:3100/api/alerts
```

Cron poll:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3100/api/cron/poll
```

Example shape:

```json
{
  "asOf": "2026-05-12T12:00:00.000Z",
  "environment": "testnet",
  "sosoEnabled": true,
  "model": {
    "version": "wave3.0",
    "weights": {
      "depth": 0.35,
      "spread": 0.25,
      "flow": 0.25,
      "sentiment": 0.15
    }
  },
  "storage": {
    "cache": "redis",
    "history": "postgres",
    "alerts": "postgres",
    "latestSnapshot": "hit"
  },
  "macroContext": {
    "source": "live",
    "lookaheadDays": 14,
    "nextEvents": [
      {
        "date": "2026-07-24",
        "events": ["CPI"]
      }
    ],
    "history": [
      {
        "event": "CPI",
        "date": "2026-06-24",
        "actual": 3.1,
        "forecast": 3,
        "surprise": 0.1,
        "direction": "above"
      }
    ]
  },
  "assets": [
    {
      "symbol": "ETH",
      "score": 78,
      "status": "Safe",
      "sodexSymbol": "vETH_vUSDC",
      "spreadBps": 3,
      "blockHeight": 132431541,
      "source": {
        "sodex": "live",
        "soso": "live",
        "ssi": "live"
      },
      "execution": {
        "notionalUsd": 100000,
        "buySlippageBps": 9,
        "sellSlippageBps": 12,
        "buyFillPct": 100,
        "sellFillPct": 100,
        "risk": "Pass"
      }
    }
  ]
}
```

## Wave Roadmap

### Wave 1, Now

Goal: prove the concept with real data.

Completed:

- Project write-up and README
- Working SoSoValue API integration
- Working SoDEX testnet orderbook fetch
- Score formula implementation
- Dashboard page for live health bars and alerts
- `/api/scores` score endpoint
- CLI score demo
- Build, typecheck, audit, and browser smoke test

### Wave 2, Completed

Goal: turn the proof of concept into a live product.

Completed:

- Background 30-second polling worker
- Vercel Cron endpoint for serverless scheduled refreshes
- Redis cache for latest score reads, enabled by `REDIS_URL`, Vercel `KV_URL`, or `UPSTASH_REDIS_URL`
- PostgreSQL latest snapshot, score history, and alert history, enabled by `DATABASE_URL` or Vercel/Supabase `POSTGRES_URL`
- Telegram alert bot delivery, enabled by Telegram environment variables
- Better historical charts backed by real score points instead of generated preview data
- Published score thresholds and score-model metadata in API responses
- Execution-quality validation against orderbook fill and slippage
- SoSoValue Indexes / SSI context using configured index tickers
- Stable `/api/score/{asset}` risk API for other builders
- `/api/alerts` endpoint for alert history
- Focused dashboard pages for Overview, Execution, and Context

Judge feedback addressed:

- The app no longer relies on page requests as the only scoring mechanism; `npm run poll:worker` runs the production poll loop and `/api/cron/poll` supports Vercel Cron.
- The Wave 2 storage path is real code, not only roadmap text: Redis can store latest snapshots, and PostgreSQL stores latest snapshots plus score/alert history in the deployed Vercel/Supabase setup.
- The score is transparent: thresholds, weights, depth band, spread band, and validation settings are returned in every score snapshot.
- The score has validation evidence: the dashboard and API show buy/sell slippage, fill percentage, and pass/degraded/fail execution quality for a configurable test size.
- Historical charts no longer draw synthetic data. They show recorded score points and wait for another poll when history is not available.
- Alerts are persisted and can be delivered to Telegram with cooldown protection.
- The dashboard has stronger visual hierarchy and separates dense analytics into focused pages instead of putting every feature on one route.

### Wave 3, Completed

Goal: make LiqSentry production-grade infrastructure.

Completed:

- Deployment-configurable watchlists through `LIQSENTRY_WATCHLIST`
- Configurable execution alert thresholds through `SLIPPAGE_WARN_BPS` and `SLIPPAGE_ALERT_BPS`
- Live SoSoValue Macro event calendar and event-history context in the Context page and API payloads
- Localized SoSoValue news reads through `SOSOVALUE_NEWS_LANGUAGE`, including `zh` for Simplified Chinese
- Historical score replay through persisted score history and the real history line on the Overview page
- Stronger upstream error handling for SoSoValue wrapper errors, HTTP failures, serialized request budgets, and 429 cooldown responses
- Updated dev tooling (`tsx` and `esbuild`) with `npm audit --audit-level=moderate` returning 0 vulnerabilities
- Final README, environment, API, and production notes updated against the current SoSoValue docs

## Production Notes

LiqSentry is read-only. It does not place trades or sign transactions. It reads live SoDEX gateway data from the on-chain orderbook stack and live SoSoValue market, feed, index, and macro data for context.

For production:

- Store secrets in the deployment secret manager.
- Run the Next.js app with `npm run start`.
- Run the polling process with `npm run poll:worker`.
- Keep `LIQSENTRY_WATCHLIST` aligned with the SoDEX markets you want active in that deployment.
- Set `SOSOVALUE_NEWS_LANGUAGE=zh` when the deployment should read Simplified Chinese SoSoValue news text.
- Keep the Supabase/Vercel `POSTGRES_URL` variables connected in production so score history and alert history remain durable across serverless instances.
- On Vercel, configure `CRON_SECRET`; Vercel Cron invokes `/api/cron/poll` using a bearer `Authorization` header.
- The linked Vercel Hobby account only supports daily cron. Use `npm run poll:worker`, an external scheduler, or a Vercel plan with higher-frequency cron for the Wave 3 30-second production polling cadence.
- SoSoValue currently documents a per-key rate limit of 20 requests/minute and 100,000 requests/month; the app uses per-endpoint caches, serialized in-process requests, `SOSOVALUE_MAX_REQUESTS_PER_MINUTE`, `SOSOVALUE_RATE_LIMIT_COOLDOWN_MS`, and stale fallback to avoid hammering the upstream API.
- Configure `DATABASE_URL` so latest snapshots, score history, and alert history survive restarts.
- Configure `REDIS_URL` only when you want Redis to serve the latest cached score snapshot ahead of PostgreSQL.
- Configure Telegram variables only for environments where alert delivery should be active.
- Keep `SODEX_ENV=testnet` for demos unless the deployment is intentionally pointed at mainnet.

Docs checked for Wave 3 on July 19, 2026:

- SoDEX Spot REST API: orderbook, ticker, recent trades, endpoint URLs, and rate-limit behavior.
- SoSoValue Introduction: base URL `https://openapi.sosovalue.com/openapi/v1` and `x-soso-api-key` header.
- SoSoValue Rate Limit: 20 requests/minute and 100,000 requests/month per API key.
- SoSoValue Response Format and Error Responses: `code`, `message`, `data`, optional `details`, and HTTP 429 handling.
- SoSoValue Currency Market Snapshot: `/currencies/{currency_id}/market-snapshot`.
- SoSoValue Feeds: `/news/hot` with configurable `language` including `zh`.
- SoSoValue Index: `/indices/{index_ticker}/constituents` and `/indices/{index_ticker}/market-snapshot`.
- SoSoValue Macro: `/macro/events` and `/macro/events/{event}/history`.
