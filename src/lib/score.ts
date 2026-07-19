import { dispatchTelegramAlerts } from "@/lib/alerts";
import { WATCHED_ASSET_SYMBOLS, resolveAssets, type WatchedAsset } from "@/lib/assets";
import {
  EXECUTION_TEST_NOTIONAL_USD,
  POLL_INTERVAL_MS,
  SLIPPAGE_ALERT_BPS,
  SLIPPAGE_WARN_BPS,
  SODEX_ENV,
  SODEX_ORDERBOOK_LIMIT,
  SODEX_SPOT_REST_URL,
  SOSO_STALE_FALLBACK_MS,
  hasSosoApiKey
} from "@/lib/config";
import { estimateExecution } from "@/lib/execution";
import {
  DEPTH_BAND_BPS,
  SCORE_WEIGHTS,
  SPREAD_DANGER_BPS,
  buildScoreModel,
  calculateLiquidityGapScore,
  clampScore,
  getStatus
} from "@/lib/model";
import { getOrderBook, getRecentTrades, getTicker } from "@/lib/sodex";
import { getMacroContext, getSosoSignals } from "@/lib/sosovalue";
import {
  cacheSnapshot,
  getAlertHistory,
  getPreviousScore,
  getRecentAssetSnapshot,
  getScoreHistory,
  getStorageState,
  persistSnapshot,
  readCachedSnapshot
} from "@/lib/storage";
import type {
  AlertItem,
  AssetScore,
  DashboardSnapshot,
  DepthBar,
  MacroContext,
  SignalScore,
  SodexOrderBook,
  SodexTicker,
  SodexTrade
} from "@/lib/types";

type SnapshotOptions = {
  forceRefresh?: boolean;
  refreshSource?: DashboardSnapshot["refreshSource"];
  notifyAlerts?: boolean;
};

export async function getDashboardSnapshot(
  symbols?: string[],
  options: SnapshotOptions = {}
): Promise<DashboardSnapshot> {
  if (!options.forceRefresh) {
    const cached = await readCachedSnapshot();

    if (cached) {
      return filterSnapshot(cached, symbols);
    }
  }

  let snapshot: DashboardSnapshot;

  try {
    snapshot = await refreshDashboardSnapshot({
      refreshSource: options.refreshSource ?? "api",
      notifyAlerts: options.notifyAlerts
    });
  } catch (error) {
    const fallbackSnapshot = await readCachedSnapshot({ allowExpired: true });

    if (!fallbackSnapshot) {
      throw error;
    }

    snapshot = fallbackSnapshot;
  }

  return filterSnapshot(snapshot, symbols);
}

export async function refreshDashboardSnapshot(options: SnapshotOptions = {}) {
  const now = new Date();
  const asOf = now.toISOString();
  const previousSnapshot = await readCachedSnapshot({ allowExpired: true });
  const [scoredAssets, macroResult] = await Promise.all([
    Promise.all(resolveAssets().map((asset) => scoreAssetSafely(asset, now, previousSnapshot))),
    getMacroContext()
  ]);
  const assets = scoredAssets.map((result) => result.asset);
  const macroContext = applyMacroContextFallback(
    macroResult,
    previousSnapshot?.macroContext,
    now
  );
  const errors = Array.from(
    new Set(
      scoredAssets
        .map((result) => result.error)
        .concat(
          assets.map((asset) => (asset.error ? `${asset.symbol}: ${asset.error}` : undefined))
        )
        .concat(macroContext.source === "error" ? `Macro: ${macroContext.error}` : undefined)
        .filter((error): error is string => Boolean(error))
    )
  );
  const newAlerts = buildAlerts(assets, now);
  let snapshot: DashboardSnapshot = {
    asOf,
    pollIntervalMs: POLL_INTERVAL_MS,
    environment: SODEX_ENV,
    sodexEndpoint: SODEX_SPOT_REST_URL,
    sosoEnabled: hasSosoApiKey(),
    refreshSource: options.refreshSource ?? "api",
    model: buildScoreModel({
      executionTestNotionalUsd: EXECUTION_TEST_NOTIONAL_USD,
      slippageWarnBps: SLIPPAGE_WARN_BPS,
      slippageAlertBps: SLIPPAGE_ALERT_BPS
    }),
    storage: getStorageState("refresh", asOf),
    macroContext,
    assets,
    alerts: newAlerts,
    errors: errors.length ? errors : undefined
  };

  await persistSnapshot(snapshot);

  snapshot = {
    ...snapshot,
    assets: await Promise.all(
      snapshot.assets.map(async (asset) => ({
        ...asset,
        history: await getScoreHistory(asset.symbol)
      }))
    ),
    alerts: await getAlertHistory(),
    storage: getStorageState("refresh", asOf)
  };

  await cacheSnapshot(snapshot);

  if (options.notifyAlerts) {
    await dispatchTelegramAlerts(newAlerts).catch(() => undefined);
  }

  return snapshot;
}

async function scoreAssetSafely(
  asset: WatchedAsset,
  now: Date,
  previousSnapshot?: DashboardSnapshot
) {
  try {
    return {
      asset: await scoreAsset(asset, now, previousSnapshot)
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown SoDEX scoring error";

    return {
      asset: await buildFallbackAsset(asset, now, message, previousSnapshot),
      error: `${asset.symbol}: ${message}`
    };
  }
}

async function scoreAsset(
  asset: WatchedAsset,
  now: Date,
  previousSnapshot?: DashboardSnapshot
): Promise<AssetScore> {
  const previousScore = await getPreviousScore(asset.symbol, 50);
  const [orderBook, trades, ticker] = await Promise.all([
    getOrderBook(asset.sodexSymbol, SODEX_ORDERBOOK_LIMIT),
    getRecentTrades(asset.sodexSymbol, 80),
    getTicker(asset.sodexSymbol)
  ]);
  const soso = await getSosoSignals(asset.sosoSymbol, ticker);
  const orderSignals = deriveOrderSignals(orderBook, trades, ticker);
  const score = calculateLiquidityGapScore({
    depth: orderSignals.depth.score,
    spread: orderSignals.spread.score,
    flow: soso.flowScore,
    sentiment: soso.sentimentScore
  });

  const liveAsset: AssetScore = {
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
      soso: soso.source,
      ssi: soso.ssiSource
    },
    signals: {
      depth: weightedSignal(orderSignals.depth, SCORE_WEIGHTS.depth),
      spread: weightedSignal(orderSignals.spread, SCORE_WEIGHTS.spread),
      flow: weightedSignal(
        {
          label: "SoSoValue Flow",
          score: Math.round(soso.flowScore),
          value: formatSignedUsd(soso.netFlowUsd ?? 0),
          detail: soso.flowDetail
        },
        SCORE_WEIGHTS.flow
      ),
      sentiment: weightedSignal(
        {
          label: "News Sentiment",
          score: Math.round(soso.sentimentScore),
          value: soso.source === "live" ? `${soso.news.length} articles` : "neutral",
          detail: soso.sentimentDetail
        },
        SCORE_WEIGHTS.sentiment
      )
    },
    execution: orderSignals.execution,
    indexContext: soso.indexContext,
    orderbook: orderSignals.orderbook,
    history: [],
    news: soso.news,
    error: soso.error
  };

  return applyMarketContextFallback(
    liveAsset,
    await getRecentMarketContext(asset.symbol, now, previousSnapshot)
  );
}

async function getRecentMarketContext(
  symbol: string,
  now: Date,
  previousSnapshot?: DashboardSnapshot
) {
  const previousAsset = previousSnapshot?.assets.find((asset) => asset.symbol === symbol);

  if (
    previousAsset &&
    isRecentEnough(previousAsset.updatedAt, now) &&
    hasUsableMarketContext(previousAsset)
  ) {
    return previousAsset;
  }

  return getRecentAssetSnapshot(symbol, SOSO_STALE_FALLBACK_MS);
}

function hasUsableMarketContext(asset: AssetScore) {
  return asset.source.soso !== "error" || asset.source.ssi !== "error";
}

function isRecentEnough(timestamp: string, now: Date) {
  const parsed = Date.parse(timestamp);
  return Number.isFinite(parsed) && now.getTime() - parsed <= SOSO_STALE_FALLBACK_MS;
}

function applyMarketContextFallback(current: AssetScore, previous?: AssetScore) {
  if (!previous) {
    return current;
  }

  let source = current.source;
  let flow = current.signals.flow;
  let sentiment = current.signals.sentiment;
  let news = current.news;
  let indexContext = current.indexContext;

  if (current.source.soso === "error" && previous.source.soso !== "error") {
    source = { ...source, soso: "fallback" };
    flow = staleSignal(previous.signals.flow, SCORE_WEIGHTS.flow, "SoSoValue flow");
    sentiment = staleSignal(
      previous.signals.sentiment,
      SCORE_WEIGHTS.sentiment,
      "SoSoValue news"
    );
    news = previous.news;
  }

  if (current.source.ssi === "error" && previous.source.ssi !== "error") {
    source = { ...source, ssi: "fallback" };
    indexContext = previous.indexContext
      ? {
          ...previous.indexContext,
          source: "fallback",
          detail: `Stale SSI context from the last successful refresh. ${previous.indexContext.detail}`
        }
      : current.indexContext;
  }

  if (source === current.source) {
    return current;
  }

  const score = calculateLiquidityGapScore({
    depth: current.signals.depth.score,
    spread: current.signals.spread.score,
    flow: flow.score,
    sentiment: sentiment.score
  });

  return {
    ...current,
    score,
    status: getStatus(score),
    source,
    signals: {
      ...current.signals,
      flow,
      sentiment
    },
    indexContext,
    news
  };
}

function applyMacroContextFallback(
  current: MacroContext,
  previous: MacroContext | undefined,
  now: Date
): MacroContext {
  if (current.source !== "error" || !previous || !isRecentEnough(previous.asOf, now)) {
    return current;
  }

  return {
    ...previous,
    source: "fallback",
    asOf: now.toISOString(),
    detail: `Stale macro context from the last successful refresh. Current upstream fetch failed. ${previous.detail}`,
    error: current.error
  };
}

function staleSignal(signal: SignalScore, weight: number, label: string) {
  return weightedSignal(
    {
      label: signal.label,
      score: signal.score,
      value: signal.value,
      detail: `Stale ${label} from the last successful refresh. Current upstream fetch failed. ${signal.detail}`
    },
    weight
  );
}

async function buildFallbackAsset(
  asset: WatchedAsset,
  now: Date,
  error: string,
  previousSnapshot?: DashboardSnapshot
): Promise<AssetScore> {
  const previousAsset = previousSnapshot?.assets.find(
    (snapshotAsset) => snapshotAsset.symbol === asset.symbol
  );
  const detail = `Last known snapshot is shown because SoDEX refresh failed: ${error}`;

  if (previousAsset) {
    return {
      ...previousAsset,
      previousScore: previousAsset.score,
      updatedAt: now.toISOString(),
      source: {
        ...previousAsset.source,
        sodex: "fallback"
      },
      signals: {
        ...previousAsset.signals,
        depth: {
          ...previousAsset.signals.depth,
          detail
        },
        spread: {
          ...previousAsset.signals.spread,
          detail
        }
      },
      execution: {
        ...previousAsset.execution,
        detail: `Last known execution test. ${detail}`
      },
      error
    };
  }

  const previousScore = await getPreviousScore(asset.symbol, 50);

  return {
    symbol: asset.symbol,
    name: asset.name,
    sodexSymbol: asset.sodexSymbol,
    score: 0,
    previousScore,
    status: "Alert",
    accent: asset.accent,
    updatedAt: now.toISOString(),
    price: 0,
    spreadBps: 10_000,
    bidDepthUsd: 0,
    askDepthUsd: 0,
    recentVolumeUsd: 0,
    source: {
      sodex: "fallback",
      soso: "error",
      ssi: "error"
    },
    signals: {
      depth: weightedSignal(
        {
          label: "Depth Ratio",
          score: 0,
          value: "unavailable",
          detail
        },
        SCORE_WEIGHTS.depth
      ),
      spread: weightedSignal(
        {
          label: "Spread Health",
          score: 0,
          value: "unavailable",
          detail
        },
        SCORE_WEIGHTS.spread
      ),
      flow: weightedSignal(
        {
          label: "SoSoValue Flow",
          score: 50,
          value: "neutral",
          detail: "Neutral flow because the primary SoDEX refresh failed."
        },
        SCORE_WEIGHTS.flow
      ),
      sentiment: weightedSignal(
        {
          label: "News Sentiment",
          score: 50,
          value: "neutral",
          detail: "Neutral sentiment because the primary SoDEX refresh failed."
        },
        SCORE_WEIGHTS.sentiment
      )
    },
    execution: {
      notionalUsd: EXECUTION_TEST_NOTIONAL_USD,
      buySlippageBps: 10_000,
      sellSlippageBps: 10_000,
      buyFillPct: 0,
      sellFillPct: 0,
      risk: "Fail",
      detail: "Execution test unavailable because SoDEX refresh failed."
    },
    orderbook: {
      bids: [],
      asks: []
    },
    history: await getScoreHistory(asset.symbol),
    news: [],
    error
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
    bestBid > 0 && bestAsk > 0 && price > 0
      ? Math.max(0, ((bestAsk - bestBid) / price) * 10_000)
      : 10_000;
  const allBidBars = toDepthBars(orderBook.bids);
  const allAskBars = toDepthBars(orderBook.asks);
  const displayBidBars = allBidBars.slice(0, 16);
  const displayAskBars = allAskBars.slice(0, 16);
  const bidDepthUsd = bandDepth(allBidBars, price, "bid");
  const askDepthUsd = bandDepth(allAskBars, price, "ask");
  const totalDepthUsd = bidDepthUsd + askDepthUsd;
  const balance =
    Math.max(bidDepthUsd, askDepthUsd) > 0
      ? Math.min(bidDepthUsd, askDepthUsd) / Math.max(bidDepthUsd, askDepthUsd)
      : 0;
  const depthValue = Math.min(1, Math.log10(totalDepthUsd + 1) / 5.5);
  const depthScore = Math.round(clampScore(100 * depthValue * (0.65 + balance * 0.35)));
  const spreadScore = Math.round(
    clampScore(100 - (spreadBps / SPREAD_DANGER_BPS) * 100)
  );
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
    execution: estimateExecution({
      bids: allBidBars,
      asks: allAskBars,
      midPrice: price,
      notionalUsd: EXECUTION_TEST_NOTIONAL_USD,
      warnBps: SLIPPAGE_WARN_BPS,
      alertBps: SLIPPAGE_ALERT_BPS
    }),
    depth: {
      label: "Depth Ratio",
      score: depthScore,
      value: formatUsd(totalDepthUsd),
      detail: `${formatUsd(bidDepthUsd)} bid / ${formatUsd(
        askDepthUsd
      )} ask inside ${DEPTH_BAND_BPS} bps`
    },
    spread: {
      label: "Spread Health",
      score: spreadScore,
      value: `${Math.round(spreadBps)} bps`,
      detail:
        spreadBps <= 25
          ? "Tight top-of-book spread"
          : "Spread is widening versus the published danger band"
    },
    orderbook: {
      bids: displayBidBars,
      asks: displayAskBars
    }
  };
}

function weightedSignal(
  signal: Omit<SignalScore, "weight" | "contribution">,
  weight: number
): SignalScore {
  return {
    ...signal,
    weight,
    contribution: Number((signal.score * weight).toFixed(1))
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
  return assets.flatMap((asset, index) => {
    if (asset.source.sodex !== "live") {
      return [];
    }

    const previousStatus = getStatus(asset.previousScore);
    const scoreDrop = asset.previousScore - asset.score;
    const enteredWarning = asset.status !== "Safe" && previousStatus === "Safe";
    const escalated = asset.status === "Alert" && previousStatus !== "Alert";
    const worsened = asset.status !== "Safe" && scoreDrop >= 8;

    if (!enteredWarning && !escalated && !worsened) {
      return [];
    }

    const reason = escalated
      ? "escalated into Alert"
      : enteredWarning
        ? `entered ${asset.status}`
        : `dropped ${scoreDrop} points inside the warning band`;

    return {
      id: `${asset.symbol}-${asset.status}-${now.getTime()}-${index}`,
      asset: asset.symbol,
      severity: asset.status,
      score: asset.score,
      message: `${asset.symbol} ${reason}; spread ${Math.round(
        asset.spreadBps
      )} bps, bid depth ${formatUsd(asset.bidDepthUsd)}, ${formatUsd(
        asset.execution.notionalUsd
      )} execution test ${asset.execution.risk}.`,
      createdAt: now.toISOString()
    };
  });
}

function filterSnapshot(snapshot: DashboardSnapshot, symbols?: string[]) {
  const wanted = new Set(
    symbols?.length
      ? symbols.map((symbol) => symbol.trim().toUpperCase()).filter(Boolean)
      : WATCHED_ASSET_SYMBOLS
  );
  const assets = snapshot.assets.filter((asset) => wanted.has(asset.symbol));

  return {
    ...snapshot,
    assets,
    alerts: snapshot.alerts.filter((alert) => wanted.has(alert.asset))
  };
}

function asNumber(value: unknown, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function formatUsd(value: number) {
  const sign = value < 0 ? "-" : "";
  const absolute = Math.abs(value);

  if (absolute >= 1_000_000_000) {
    return `${sign}$${(absolute / 1_000_000_000).toFixed(2)}B`;
  }

  if (absolute >= 1_000_000) {
    return `${sign}$${(absolute / 1_000_000).toFixed(2)}M`;
  }

  if (absolute >= 1_000) {
    return `${sign}$${(absolute / 1_000).toFixed(1)}K`;
  }

  return `${sign}$${absolute.toFixed(0)}`;
}

function formatSignedUsd(value: number) {
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}${formatUsd(Math.abs(value))}`;
}
