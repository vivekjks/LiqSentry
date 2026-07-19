export type OrderLevel = [price: string, quantity: string];

export type SodexOrderBook = {
  blockTime: number;
  blockHeight: number;
  updateID: number;
  bids: OrderLevel[];
  asks: OrderLevel[];
};

export type SodexTrade = {
  t: number;
  T: number;
  s: string;
  S: "BUY" | "SELL";
  p: string;
  q: string;
};

export type SodexTicker = {
  symbol: string;
  lastPx: string;
  volume: string;
  quoteVolume: string;
  changePct: number;
  askPx: string;
  askSz: string;
  bidPx: string;
  bidSz: string;
};

export type SignalScore = {
  label: string;
  score: number;
  weight: number;
  contribution: number;
  value: string;
  detail: string;
};

export type LiquidityStatus = "Safe" | "Watch" | "Alert";
export type SourceState = "live" | "fallback" | "neutral" | "error" | "disabled";

export type ExecutionRisk = "Pass" | "Degraded" | "Fail";

export type ExecutionValidation = {
  notionalUsd: number;
  buySlippageBps: number;
  sellSlippageBps: number;
  buyFillPct: number;
  sellFillPct: number;
  risk: ExecutionRisk;
  detail: string;
};

export type IndexContext = {
  ticker: string;
  label: string;
  price: number;
  changePct24h: number;
  roi7d: number;
  roi1m: number;
  constituentWeight?: number;
  source: Exclude<SourceState, "disabled">;
  detail: string;
};

export type MacroEventDay = {
  date: string;
  events: string[];
};

export type MacroHistoryPoint = {
  event: string;
  date: string;
  actual?: number;
  forecast?: number;
  previous?: number;
  surprise?: number;
  direction: "above" | "below" | "inline" | "unknown";
};

export type MacroContext = {
  source: Exclude<SourceState, "disabled">;
  asOf: string;
  lookaheadDays: number;
  nextEvents: MacroEventDay[];
  history: MacroHistoryPoint[];
  detail: string;
  error?: string;
};

export type AssetScore = {
  symbol: string;
  name: string;
  sodexSymbol: string;
  score: number;
  previousScore: number;
  status: LiquidityStatus;
  accent: string;
  updatedAt: string;
  price: number;
  spreadBps: number;
  bidDepthUsd: number;
  askDepthUsd: number;
  recentVolumeUsd: number;
  blockHeight?: number;
  blockTime?: number;
  source: {
    sodex: "live" | "fallback";
    soso: "live" | "neutral" | "fallback" | "error";
    ssi: "live" | "neutral" | "fallback" | "error";
  };
  signals: {
    depth: SignalScore;
    spread: SignalScore;
    flow: SignalScore;
    sentiment: SignalScore;
  };
  execution: ExecutionValidation;
  indexContext?: IndexContext;
  orderbook: {
    bids: DepthBar[];
    asks: DepthBar[];
  };
  history: ScorePoint[];
  news: NewsItem[];
  error?: string;
};

export type DepthBar = {
  price: number;
  quantity: number;
  notional: number;
};

export type ScorePoint = {
  at: string;
  score: number;
};

export type NewsItem = {
  title: string;
  source?: string;
  url?: string;
  releasedAt?: string;
};

export type AlertItem = {
  id: string;
  asset: string;
  severity: LiquidityStatus;
  score: number;
  message: string;
  createdAt: string;
};

export type ScoreModel = {
  version: string;
  depthBandBps: number;
  spreadDangerBps: number;
  weights: Record<keyof AssetScore["signals"], number>;
  thresholds: Array<{
    status: LiquidityStatus;
    minScore: number;
    maxScore: number;
    meaning: string;
  }>;
  executionTestNotionalUsd: number;
  slippageWarnBps: number;
  slippageAlertBps: number;
};

export type StorageState = {
  cache: "redis" | "postgres" | "memory";
  history: "postgres" | "memory";
  alerts: "postgres" | "memory";
  latestSnapshot: "hit" | "miss" | "refresh";
  cacheAgeMs: number;
  lastPersistedAt?: string;
};

export type StorageHealth = {
  redis: "ok" | "disabled" | "error";
  postgres: "ok" | "disabled" | "error";
};

export type DashboardSnapshot = {
  asOf: string;
  pollIntervalMs: number;
  environment: string;
  sodexEndpoint: string;
  sosoEnabled: boolean;
  refreshSource: "api" | "worker" | "cli";
  model: ScoreModel;
  storage: StorageState;
  macroContext?: MacroContext;
  assets: AssetScore[];
  alerts: AlertItem[];
  errors?: string[];
};
