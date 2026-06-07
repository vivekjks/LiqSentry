import { SOSOVALUE_BASE_URL, SOSOVALUE_INDEX_TICKERS } from "@/lib/config";
import { fetchJson, toQuery } from "@/lib/http";
import type { IndexContext, NewsItem, SodexTicker } from "@/lib/types";

type SosoEnvelope<T> = {
  code: number;
  message: string;
  data: T;
};

type CurrencyListItem = {
  currency_id: string;
  symbol: string;
  name: string;
};

type CurrencySnapshot = {
  price?: number | string;
  change_pct_24h?: number | string;
  turnover_24h?: number | string;
  turnover_rate?: number | string;
  marketcap?: number | string;
};

type NewsSearchResponse = {
  list?: Array<{
    title?: string;
    content?: string;
    source_link?: string;
    create_time?: number | string;
    release_time?: number | string;
    author?: string;
    nick_name?: string;
  }>;
};

type IndexSnapshot = {
  price?: number | string;
  change_pct_24h?: number | string;
  "24h_change_pct"?: number | string;
  roi_7d?: number | string;
  "7day_roi"?: number | string;
  roi_1m?: number | string;
  "1month_roi"?: number | string;
};

type IndexConstituent = {
  currency_id?: string;
  symbol?: string;
  weight?: number | string;
};

type Cached<T> = {
  expiresAt: number;
  value: T;
};

export type SosoSignals = {
  source: "live" | "neutral" | "error";
  ssiSource: "live" | "neutral" | "error";
  flowScore: number;
  flowDetail: string;
  netFlowUsd?: number;
  sentimentScore: number;
  sentimentDetail: string;
  indexContext?: IndexContext;
  news: NewsItem[];
  error?: string;
};

const cache = new Map<string, Cached<unknown>>();
const pending = new Map<string, Promise<unknown>>();
const KNOWN_CURRENCY_IDS: Record<string, string> = {
  BTC: "1673723677362319866",
  ETH: "1673723677362319867",
  SOL: "1673723677362319875"
};
const SYMBOL_ALIASES: Record<string, string[]> = {
  BTC: ["btc", "bitcoin"],
  ETH: ["eth", "ethereum"],
  SOL: ["sol", "solana"]
};

function getApiKey() {
  return process.env.SOSOVALUE_API_KEY?.trim();
}

function asNumber(value: unknown, fallback: unknown = 0) {
  const parsed = Number(value);
  const parsedFallback = Number(fallback);
  return Number.isFinite(parsed)
    ? parsed
    : Number.isFinite(parsedFallback)
      ? parsedFallback
      : 0;
}

async function cached<T>(key: string, ttlMs: number, loader: () => Promise<T>) {
  const existing = cache.get(key) as Cached<T> | undefined;

  if (existing && existing.expiresAt > Date.now()) {
    return existing.value;
  }

  const inFlight = pending.get(key) as Promise<T> | undefined;

  if (inFlight) {
    return inFlight;
  }

  const request = loader()
    .then((value) => {
      cache.set(key, { expiresAt: Date.now() + ttlMs, value });
      return value;
    })
    .finally(() => {
      pending.delete(key);
    });

  pending.set(key, request);
  return request;
}

async function fetchSoso<T>(path: string) {
  const apiKey = getApiKey();

  if (!apiKey) {
    throw new Error("SOSOVALUE_API_KEY is not configured");
  }

  const response = await fetchJson<SosoEnvelope<T>>(`${SOSOVALUE_BASE_URL}${path}`, {
    upstream: "SoSoValue",
    headers: {
      "x-soso-api-key": apiKey
    }
  });

  if (response.code !== 0) {
    throw new Error(response.message ?? `SoSoValue returned code ${response.code}`);
  }

  return response.data;
}

async function getCurrencyId(symbol: string) {
  const upperSymbol = symbol.toUpperCase();

  try {
    const currencies = await cached("soso:currencies", 5 * 60_000, () =>
      fetchSoso<CurrencyListItem[]>("/currencies")
    );
    const resolvedId = currencies.find(
      (currency) => currency.symbol.toUpperCase() === upperSymbol
    )?.currency_id;

    if (resolvedId) {
      return resolvedId;
    }
  } catch {
    // Fall through to known IDs so a currency-list hiccup does not block core assets.
  }

  return KNOWN_CURRENCY_IDS[upperSymbol];
}

async function getMarketSnapshot(symbol: string) {
  const currencyId = await getCurrencyId(symbol);

  if (!currencyId) {
    throw new Error(`No SoSoValue currency_id found for ${symbol}`);
  }

  return cached(`soso:snapshot:${symbol}`, 30_000, () =>
    fetchSoso<CurrencySnapshot>(`/currencies/${currencyId}/market-snapshot`)
  );
}

async function getNews(symbol: string) {
  const hotNews = await cached("soso:news:hot", 60_000, () =>
    fetchSoso<NewsSearchResponse>(
      `/news/hot${toQuery({ page: 1, page_size: 50, language: "en" })}`
    )
  );
  const upperSymbol = symbol.toUpperCase();
  const matches =
    hotNews.list?.filter((item) =>
      `${item.title ?? ""} ${stripHtml(item.content ?? "")}`
        .toUpperCase()
        .includes(upperSymbol)
    ) ?? [];

  return {
    ...hotNews,
    list: matches.length ? matches.slice(0, 10) : hotNews.list?.slice(0, 10)
  };
}

async function getIndexContext(symbol: string): Promise<IndexContext | undefined> {
  const aliases = SYMBOL_ALIASES[symbol.toUpperCase()] ?? [symbol.toLowerCase()];

  for (const ticker of SOSOVALUE_INDEX_TICKERS) {
    const constituents = await cached(`soso:index:${ticker}:constituents`, 60_000, () =>
      fetchSoso<IndexConstituent[]>(`/indices/${ticker}/constituents`)
    );
    const constituent = constituents.find((item) =>
      aliases.includes(String(item.symbol ?? "").toLowerCase())
    );

    if (!constituent) {
      continue;
    }

    const snapshot = await cached(`soso:index:${ticker}:snapshot`, 30_000, () =>
      fetchSoso<IndexSnapshot>(`/indices/${ticker}/market-snapshot`)
    );
    const changePct24h = asNumber(
      snapshot.change_pct_24h,
      snapshot["24h_change_pct"] ?? 0
    );
    const roi7d = asNumber(snapshot.roi_7d, snapshot["7day_roi"] ?? 0);
    const roi1m = asNumber(snapshot.roi_1m, snapshot["1month_roi"] ?? 0);
    const parsedWeight = Number(constituent.weight);
    const weight = Number.isFinite(parsedWeight) ? parsedWeight : undefined;

    return {
      ticker,
      label: formatIndexLabel(ticker),
      price: asNumber(snapshot.price),
      changePct24h,
      roi7d,
      roi1m,
      constituentWeight: weight,
      source: "live",
      detail: `${formatIndexLabel(ticker)} context: ${formatPercent(
        changePct24h
      )} 24h, ${formatPercent(roi7d)} 7d${
        weight !== undefined ? `, ${formatPercent(weight)} constituent weight` : ""
      }`
    };
  }

  return undefined;
}

function scoreFlow(snapshot: CurrencySnapshot | undefined, ticker?: SodexTicker) {
  const changePct = normalizePercent(asNumber(snapshot?.change_pct_24h, ticker?.changePct ?? 0));
  const turnover = asNumber(snapshot?.turnover_24h, ticker?.quoteVolume ?? 0);
  const volumeConfidence = Math.min(1, Math.max(0.2, Math.log10(turnover + 1) / 10));
  const score = Math.min(100, Math.max(0, 50 + changePct * 4 * volumeConfidence));
  const netFlowUsd = turnover * (changePct / 100);

  return {
    score,
    netFlowUsd,
    detail:
      turnover > 0
        ? `${formatUsd(netFlowUsd)} directional flow proxy from 24h turnover`
        : "Neutral flow proxy; turnover unavailable"
  };
}

function scoreSentiment(news: NewsSearchResponse | undefined) {
  const items = news?.list?.slice(0, 8) ?? [];
  const text = items
    .map((item) => `${item.title ?? ""} ${stripHtml(item.content ?? "")}`)
    .join(" ")
    .toLowerCase();

  const positive = [
    "inflow",
    "rally",
    "surge",
    "approval",
    "record",
    "accumulat",
    "bullish",
    "growth",
    "breakout",
    "rebound"
  ];
  const negative = [
    "outflow",
    "sell-off",
    "crash",
    "liquidat",
    "exploit",
    "hack",
    "lawsuit",
    "risk",
    "drop",
    "plunge",
    "bearish",
    "thin"
  ];

  const positiveHits = positive.reduce(
    (total, word) => total + countMatches(text, word),
    0
  );
  const negativeHits = negative.reduce(
    (total, word) => total + countMatches(text, word),
    0
  );
  const score = Math.min(100, Math.max(0, 52 + positiveHits * 7 - negativeHits * 8));

  return {
    score,
    detail:
      items.length > 0
        ? `${positiveHits} positive / ${negativeHits} risk terms in recent news`
        : "Neutral sentiment; no recent SoSoValue news matched",
    news: items.map<NewsItem>((item) => ({
      title: stripHtml(item.title ?? "Untitled SoSoValue item"),
      source: item.author ?? item.nick_name,
      url: item.source_link,
      releasedAt: formatReleaseTime(item.release_time ?? item.create_time)
    }))
  };
}

export async function getSosoSignals(symbol: string, ticker?: SodexTicker) {
  if (!getApiKey()) {
    const fallback = scoreFlow(undefined, ticker);

    return {
      source: "neutral",
      ssiSource: "neutral",
      flowScore: fallback.score,
      flowDetail: `${fallback.detail} because SoSoValue key is not configured`,
      netFlowUsd: fallback.netFlowUsd,
      sentimentScore: 55,
      sentimentDetail: "Neutral sentiment until SOSOVALUE_API_KEY is set",
      news: []
    } satisfies SosoSignals;
  }

  try {
    const [snapshotResult, newsResult, indexResult] = await Promise.allSettled([
      getMarketSnapshot(symbol),
      getNews(symbol),
      getIndexContext(symbol)
    ]);
    const snapshot =
      snapshotResult.status === "fulfilled" ? snapshotResult.value : undefined;
    const news = newsResult.status === "fulfilled" ? newsResult.value : undefined;
    const indexContext =
      indexResult.status === "fulfilled" ? indexResult.value : undefined;

    const flow = scoreFlow(snapshot, ticker);
    const sentiment = news
      ? scoreSentiment(news)
      : {
          score: 52,
          detail:
            snapshot || indexContext
              ? "Neutral sentiment fallback; SoSoValue news was rate-limited"
              : "Neutral sentiment fallback after SoSoValue API error",
          news: []
        };
    const source = snapshot || news ? "live" : "error";
    const error =
      source === "error"
        ? [
            snapshotResult.status === "rejected" ? snapshotResult.reason : undefined,
            newsResult.status === "rejected" ? newsResult.reason : undefined
          ].find((reason): reason is Error => reason instanceof Error)?.message ??
          "SoSoValue calls failed"
        : undefined;

    return {
      source,
      ssiSource:
        indexContext
          ? "live"
          : indexResult.status === "rejected"
            ? "error"
            : "neutral",
      flowScore: flow.score,
      flowDetail:
        source === "live" ? flow.detail : `${flow.detail}; SoSoValue fallback after API error`,
      netFlowUsd: flow.netFlowUsd,
      sentimentScore: sentiment.score,
      sentimentDetail: sentiment.detail,
      indexContext,
      news: sentiment.news,
      error
    } satisfies SosoSignals;
  } catch (error) {
    const fallback = scoreFlow(undefined, ticker);
    const message = error instanceof Error ? error.message : "Unknown SoSoValue error";

    return {
      source: "error",
      ssiSource: "error",
      flowScore: fallback.score,
      flowDetail: `${fallback.detail}; SoSoValue fallback after API error`,
      netFlowUsd: fallback.netFlowUsd,
      sentimentScore: 50,
      sentimentDetail: "Neutral sentiment fallback after SoSoValue API error",
      news: [],
      error: message
    } satisfies SosoSignals;
  }
}

function countMatches(text: string, word: string) {
  return text.split(word).length - 1;
}

function stripHtml(value: string) {
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function formatReleaseTime(value: number | string | undefined) {
  const rawTimestamp = Number(value);

  if (!Number.isFinite(rawTimestamp)) {
    return undefined;
  }

  const timestamp = rawTimestamp < 1_000_000_000_000 ? rawTimestamp * 1_000 : rawTimestamp;

  return new Date(timestamp).toISOString();
}

function normalizePercent(value: number) {
  return Math.abs(value) <= 1 ? value * 100 : value;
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

function formatIndexLabel(ticker: string) {
  const normalized = ticker.trim().toLowerCase();

  if (normalized === "ssimag7") {
    return "SSI MAG7";
  }

  if (normalized === "ssilayer1") {
    return "SSI Layer1";
  }

  return normalized.replace(/^ssi/, "SSI ").toUpperCase();
}

function formatPercent(value: number) {
  return `${normalizePercent(value).toFixed(2)}%`;
}
