import { resolveAssets, type WatchedAsset } from "@/lib/assets";
import { POLL_INTERVAL_MS, SODEX_ENV, SODEX_SPOT_REST_URL, hasSosoApiKey } from "@/lib/config";
import { appendScore, getPreviousScore } from "@/lib/history";
import { getOrderBook, getRecentTrades, getTicker } from "@/lib/sodex";
import { getSosoSignals } from "@/lib/sosovalue";
import type {
  AlertItem,
  AssetScore,
  DashboardSnapshot,
  DepthBar,
  LiquidityStatus,
  SignalScore,
  SodexOrderBook,
  SodexTicker,
  SodexTrade
} from "@/lib/types";

const DEPTH_BAND_BPS = 200;
const SPREAD_DANGER_BPS = 180;

export async function getDashboardSnapshot(symbols?: string[]): Promise<DashboardSnapshot> {
  const now = new Date();
  const assets: AssetScore[] = [];

  for (const asset of resolveAssets(symbols)) {
    assets.push(await scoreAsset(asset, now));
  }

  return {
    asOf: now.toISOString(),
    pollIntervalMs: POLL_INTERVAL_MS,
    environment: SODEX_ENV,
    sodexEndpoint: SODEX_SPOT_REST_URL,
    sosoEnabled: hasSosoApiKey(),
    assets,
    alerts: buildAlerts(assets, now)
  };
}

async function scoreAsset(asset: WatchedAsset, now: Date): Promise<AssetScore> {
  const [orderBook, trades, ticker] = await Promise.all([
    getOrderBook(asset.sodexSymbol, 40),
    getRecentTrades(asset.sodexSymbol, 80),
    getTicker(asset.sodexSymbol)
  ]);
  const soso = await getSosoSignals(asset.sosoSymbol, ticker);
  const orderSignals = deriveOrderSignals(orderBook, trades, ticker);
  const previousScore = getPreviousScore(asset.symbol, 50);
  const score = Math.round(
    orderSignals.depth.score * 0.35 +
      orderSignals.spread.score * 0.25 +
      soso.flowScore * 0.25 +
      soso.sentimentScore * 0.15
  );
  const history = appendScore(asset.symbol, score, now);

  return {
    symbol: asset.symbol,
    name: asset.name,
    sodexSymbol: asset.sodexSymbol,
    score,
    previousScore,
    status: getStatus(score),
    accent: asset.accent,
    updatedAt: now.toISOString(),
    price: orderSignals.price,
    spreadBps: orderSignals.spreadBps,
    bidDepthUsd: orderSignals.bidDepthUsd,
    askDepthUsd: orderSignals.askDepthUsd,
    recentVolumeUsd: orderSignals.recentVolumeUsd,
    blockHeight: orderBook.blockHeight,
    blockTime: orderBook.blockTime,
    source: {
      sodex: "live",
      soso: soso.source
    },
    signals: {
      depth: orderSignals.depth,
      spread: orderSignals.spread,
      flow: {
        label: "SoSoValue Flow",
        score: Math.round(soso.flowScore),
        value: formatSignedUsd(soso.netFlowUsd ?? 0),
        detail: soso.flowDetail
      },
      sentiment: {
        label: "News Sentiment",
        score: Math.round(soso.sentimentScore),
        value: soso.source === "live" ? `${soso.news.length} articles` : "neutral",
        detail: soso.sentimentDetail
      }
    },
    orderbook: orderSignals.orderbook,
    history,
    news: soso.news
  };
}

function deriveOrderSignals(
  orderBook: SodexOrderBook,
  trades: SodexTrade[],
  ticker?: SodexTicker
) {
  const bestBid = asNumber(orderBook.bids[0]?.[0], asNumber(ticker?.bidPx));
  const bestAsk = asNumber(orderBook.asks[0]?.[0], asNumber(ticker?.askPx));
  const lastPrice = asNumber(ticker?.lastPx);
  const price = bestBid > 0 && bestAsk > 0 ? (bestBid + bestAsk) / 2 : lastPrice;
  const spreadBps =
    bestBid > 0 && bestAsk > 0 && price > 0 ? ((bestAsk - bestBid) / price) * 10_000 : 10_000;
  const bidBars = toDepthBars(orderBook.bids).slice(0, 16);
  const askBars = toDepthBars(orderBook.asks).slice(0, 16);
  const bidDepthUsd = bandDepth(bidBars, price, "bid");
  const askDepthUsd = bandDepth(askBars, price, "ask");
  const totalDepthUsd = bidDepthUsd + askDepthUsd;
  const balance =
    Math.max(bidDepthUsd, askDepthUsd) > 0
      ? Math.min(bidDepthUsd, askDepthUsd) / Math.max(bidDepthUsd, askDepthUsd)
      : 0;
  const depthValue = Math.min(1, Math.log10(totalDepthUsd + 1) / 5.5);
  const depthScore = Math.round(100 * depthValue * (0.65 + balance * 0.35));
  const spreadScore = Math.round(Math.max(0, 100 - (spreadBps / SPREAD_DANGER_BPS) * 100));
  const recentVolumeUsd = trades.reduce(
    (total, trade) => total + asNumber(trade.p) * asNumber(trade.q),
    0
  );

  return {
    price,
    spreadBps,
    bidDepthUsd,
    askDepthUsd,
    recentVolumeUsd,
    depth: {
      label: "Depth Ratio",
      score: depthScore,
      value: formatUsd(totalDepthUsd),
      detail: `${formatUsd(bidDepthUsd)} bid / ${formatUsd(askDepthUsd)} ask inside ${DEPTH_BAND_BPS} bps`
    } satisfies SignalScore,
    spread: {
      label: "Spread Health",
      score: spreadScore,
      value: `${Math.round(spreadBps)} bps`,
      detail:
        spreadBps <= 25
          ? "Tight top-of-book spread"
          : "Spread is widening versus the Wave 1 safety band"
    } satisfies SignalScore,
    orderbook: {
      bids: bidBars,
      asks: askBars
    }
  };
}

function toDepthBars(levels: [string, string][]): DepthBar[] {
  return levels
    .map(([price, quantity]) => {
      const parsedPrice = asNumber(price);
      const parsedQuantity = asNumber(quantity);

      return {
        price: parsedPrice,
        quantity: parsedQuantity,
        notional: parsedPrice * parsedQuantity
      };
    })
    .filter((level) => level.price > 0 && level.quantity > 0);
}

function bandDepth(levels: DepthBar[], mid: number, side: "bid" | "ask") {
  if (mid <= 0) {
    return 0;
  }

  const boundary =
    side === "bid" ? mid * (1 - DEPTH_BAND_BPS / 10_000) : mid * (1 + DEPTH_BAND_BPS / 10_000);

  return levels.reduce((total, level) => {
    const inBand = side === "bid" ? level.price >= boundary : level.price <= boundary;
    return inBand ? total + level.notional : total;
  }, 0);
}

function buildAlerts(assets: AssetScore[], now: Date): AlertItem[] {
  return assets
    .filter((asset) => asset.status !== "Safe" || asset.score < asset.previousScore - 8)
    .map((asset, index) => {
      const severity = asset.score < 20 ? "Alert" : "Watch";
      const direction =
        asset.score < asset.previousScore
          ? `down ${asset.previousScore - asset.score} pts`
          : "inside warning band";

      return {
        id: `${asset.symbol}-${now.getTime()}-${index}`,
        asset: asset.symbol,
        severity,
        score: asset.score,
        message: `${asset.symbol} liquidity ${direction}; spread ${Math.round(asset.spreadBps)} bps, bid depth ${formatUsd(asset.bidDepthUsd)}.`,
        createdAt: now.toISOString()
      };
    });
}

function getStatus(score: number): LiquidityStatus {
  if (score < 20) {
    return "Alert";
  }

  if (score < 40) {
    return "Watch";
  }

  return "Safe";
}

function asNumber(value: unknown, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function formatUsd(value: number) {
  const absolute = Math.abs(value);

  if (absolute >= 1_000_000_000) {
    return `$${(value / 1_000_000_000).toFixed(2)}B`;
  }

  if (absolute >= 1_000_000) {
    return `$${(value / 1_000_000).toFixed(2)}M`;
  }

  if (absolute >= 1_000) {
    return `$${(value / 1_000).toFixed(1)}K`;
  }

  return `$${value.toFixed(0)}`;
}

function formatSignedUsd(value: number) {
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}${formatUsd(Math.abs(value))}`;
}
