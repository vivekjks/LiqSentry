# LiqSentry

Real-time liquidity health monitor for on-chain assets, powered by SoDEX and SoSoValue.

LiqSentry watches SoDEX orderbook liquidity for BTC, ETH, and SOL, enriches it with SoSoValue market flow and news context, and turns everything into one Liquidity Gap Score from 0 to 100 every 30 seconds.

The goal is to warn traders before liquidity gets thin enough to make an exit expensive, delayed, or impossible.

## What It Does

LiqSentry gives each watched asset a live liquidity health state:

- `Safe`: score is 40 or higher
- `Watch`: score is 20 to 39
- `Alert`: score is below 20

The Wave 1 dashboard includes:

- Live score cards for BTC, ETH, and SOL
- SoDEX orderbook depth display
- Bid and ask liquidity inside the near-mid safety band
- Spread health in basis points
- SoSoValue flow and news-sentiment signals
- In-memory 24-hour-style score history preview
- Alert log for assets that fall into Watch or Alert
- Public `/api/scores` endpoint for the current score snapshot

## Why It Matters

SoDEX gives traders an on-chain orderbook trading experience, but traders still need early warning when the book starts getting thin. Thin liquidity can cause wide spreads, bad fills, and high slippage.

LiqSentry turns raw orderbook and market-intelligence data into a simple risk number that is easy to understand during a trade.

## Current Wave 1 Build

Wave 1 is now a working proof of concept.

Built in this repo:

- Node.js + Next.js app using React and TypeScript
- Live SoDEX Spot REST reads from the testnet gateway
- Live SoSoValue OpenAPI reads using the required `x-soso-api-key` header
- Liquidity Gap Score engine
- Dashboard UI with health cards, orderbook depth, history, and alerts
- API endpoints:
  - `GET /api/health`
  - `GET /api/scores`
- CLI score check:
  - `npm run score:once`
- Reference Python formula:
  - `scripts/score_formula.py`

SoDEX orderbook responses include block metadata such as `blockHeight`, `blockTime`, bid levels, and ask levels. The Wave 1 app reads those live gateway responses, so the demo is using real SoDEX orderbook data rather than static fixtures.

## Data Flow

1. The app requests SoDEX orderbook and recent trade data for:
   - `vBTC_vUSDC`
   - `vETH_vUSDC`
   - `vSOL_vUSDC`
2. It requests SoSoValue market snapshots for BTC, ETH, and SOL.
3. It requests SoSoValue hot news once per refresh window and filters that context locally.
4. It calculates the Liquidity Gap Score.
5. It stores recent score points in memory for Wave 1 charting.
6. It returns the result to the dashboard and `/api/scores`.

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

## Tech Stack

- Next.js App Router
- React
- TypeScript
- Node.js
- SoDEX Spot REST API
- SoSoValue OpenAPI

Current Wave 1 storage is in memory. Wave 2 will move latest scores to Redis and durable history to PostgreSQL.

## Environment

The local `.env` file is already set for the Wave 1 demo.

Required values:

```bash
SOSOVALUE_API_KEY=your_key_here
SOSOVALUE_BASE_URL=https://openapi.sosovalue.com/openapi/v1
SODEX_ENV=testnet
POLL_INTERVAL_MS=30000
```

`.env` is ignored by git so the real API key is not committed.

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
npm run typecheck
npm run build
npm audit --audit-level=moderate
```

## API

Health check:

```bash
curl http://127.0.0.1:3100/api/health
```

Current scores:

```bash
curl http://127.0.0.1:3100/api/scores
```

Filter assets:

```bash
curl "http://127.0.0.1:3100/api/scores?assets=BTC,ETH"
```

Example shape:

```json
{
  "asOf": "2026-05-12T12:00:00.000Z",
  "environment": "testnet",
  "sosoEnabled": true,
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
        "soso": "live"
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

### Wave 2, May 18 to May 29

Goal: turn the proof of concept into a live product.

Planned:

- Background 30-second polling worker
- Redis cache for latest score reads
- PostgreSQL score history and alert history
- Telegram alert bot
- Better historical charts
- Deployed Next.js dashboard
- Public demo link

### Wave 3, June 4 to June 15

Goal: make LiqSentry production-grade infrastructure.

Planned:

- User watchlists
- Per-user alert thresholds
- AI-generated alert explanations
- Historical score replay
- Stable `/score/{asset}` risk API for other builders
- SoDEX UI embed exploration
- Final demo and documentation package

## Production Notes

Wave 1 is read-only. It does not place trades or sign transactions. It reads live SoDEX gateway data from the on-chain orderbook stack and live SoSoValue data for market context.

For production, move secrets to the deployment secret manager, replace in-memory history with Redis and PostgreSQL, and add a persistent polling worker so score generation is not tied to page requests.
