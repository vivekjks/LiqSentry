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
  value: string;
  detail: string;
};

export type LiquidityStatus = "Safe" | "Watch" | "Alert";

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
    soso: "live" | "neutral" | "error";
  };
  signals: {
    depth: SignalScore;
    spread: SignalScore;
    flow: SignalScore;
    sentiment: SignalScore;
  };
  orderbook: {
    bids: DepthBar[];
    asks: DepthBar[];
  };
  history: ScorePoint[];
  news: NewsItem[];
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

export type DashboardSnapshot = {
  asOf: string;
  pollIntervalMs: number;
  environment: string;
  sodexEndpoint: string;
  sosoEnabled: boolean;
  assets: AssetScore[];
  alerts: AlertItem[];
};
