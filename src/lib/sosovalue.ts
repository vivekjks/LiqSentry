import {
  SOSOVALUE_BASE_URL,
  SOSOVALUE_INDEX_TICKERS,
  SOSOVALUE_MACRO_HISTORY_EVENTS,
  SOSOVALUE_MACRO_HISTORY_LIMIT,
  SOSOVALUE_MACRO_LOOKAHEAD_DAYS,
  SOSOVALUE_MAX_REQUESTS_PER_MINUTE,
  SOSOVALUE_NEWS_LANGUAGE,
  SOSOVALUE_RATE_LIMIT_COOLDOWN_MS
} from "@/lib/config";
import { UpstreamError, fetchJson, toQuery } from "@/lib/http";
import type {
  IndexContext,
  MacroContext,
  MacroEventDay,
  MacroHistoryPoint,
  NewsItem,
  SodexTicker
} from "@/lib/types";

type SosoEnvelope<T> = {
  code: number;
  message: string;
  data: T;
  details?: unknown;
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

type MacroEventResponse = Array<{
  date?: string;
  events?: string[];
}>;

type MacroHistoryResponse = Array<{
  date?: string;
  actual?: number | string;
  forecast?: number | string;
  previous?: number | string;
}>;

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
let rateLimitedUntil = 0;
let requestQueue = Promise.resolve();
const requestTimestamps: number[] = [];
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
  return queueSosoRequest(async () => {
    const apiKey = getApiKey();

    if (!apiKey) {
      throw new Error("SOSOVALUE_API_KEY is not configured");
    }

    assertSosoRateLimitOpen();
    reserveSosoRequestSlot();

    try {
      const response = await fetchJson<SosoEnvelope<T>>(`${SOSOVALUE_BASE_URL}${path}`, {
        upstream: "SoSoValue",
        headers: {
          "x-soso-api-key": apiKey
        }
      });

      if (response.code !== 0) {
        const error = toSosoEnvelopeError(response);
        rememberSosoRateLimit(error);
        throw error;
      }

      return response.data;
    } catch (error) {
      rememberSosoRateLimit(error);
      throw error;
    }
  });
}

function queueSosoRequest<T>(loader: () => Promise<T>) {
  const request = requestQueue.then(loader, loader);
  requestQueue = request.then(
    () => undefined,
    () => undefined
  );

  return request;
}

function assertSosoRateLimitOpen() {
  const retryAfterMs = rateLimitedUntil - Date.now();

  if (retryAfterMs <= 0) {
    return;
  }

  throw new UpstreamError(
    `SoSoValue rate limit cooldown is active for ${Math.ceil(retryAfterMs / 1000)}s`,
    429,
    "SoSoValue",
    Math.ceil(retryAfterMs / 1000)
  );
}

function reserveSosoRequestSlot() {
  const now = Date.now();

  while (requestTimestamps.length && requestTimestamps[0] <= now - 60_000) {
    requestTimestamps.shift();
  }

  if (requestTimestamps.length < SOSOVALUE_MAX_REQUESTS_PER_MINUTE) {
    requestTimestamps.push(now);
    return;
  }

  rateLimitedUntil = Math.max(rateLimitedUntil, requestTimestamps[0] + 60_000);
  assertSosoRateLimitOpen();
}

function toSosoEnvelopeError<T>(response: SosoEnvelope<T>) {
  const details =
    typeof response.details === "string"
      ? response.details
      : response.details
        ? ` ${JSON.stringify(response.details)}`
        : "";
  const retryAfterSeconds = getDetailsRetryAfterSeconds(response.details);

  return new UpstreamError(
    response.message
      ? `SoSoValue returned code ${response.code}: ${response.message}${details}`
      : `SoSoValue returned code ${response.code}${details}`,
    isSosoRateLimitCode(response.code) ? 429 : undefined,
    "SoSoValue",
    retryAfterSeconds
  );
}

function rememberSosoRateLimit(error: unknown) {
  if (!isSosoRateLimitError(error)) {
    return;
  }

  const retryAfterMs =
    error instanceof UpstreamError && error.retryAfterSeconds !== undefined
      ? Math.max(1_000, error.retryAfterSeconds * 1_000)
      : SOSOVALUE_RATE_LIMIT_COOLDOWN_MS;
  rateLimitedUntil = Math.max(rateLimitedUntil, Date.now() + retryAfterMs);
}

function isSosoRateLimitError(error: unknown) {
  if (error instanceof UpstreamError && error.status === 429) {
    return true;
  }

  if (!(error instanceof Error)) {
    return false;
  }

  return /rate limit|too many requests|402901|42901/i.test(error.message);
}

function isRejectedRateLimit(result: PromiseSettledResult<unknown>) {
  return result.status === "rejected" && isSosoRateLimitError(result.reason);
}

function getRejectedErrorMessage(results: PromiseSettledResult<unknown>[]) {
  const reason = results
    .filter((result) => result.status === "rejected")
    .map((result) => result.reason)
    .find((value): value is Error => value instanceof Error);

  return reason?.message;
}

function isSosoRateLimitCode(code: number) {
  return code === 42901 || code === 402901;
}

function getDetailsRetryAfterSeconds(details: unknown) {
  if (!details || typeof details !== "object") {
    return undefined;
  }

  const value = (details as Record<string, unknown>).retry_after;
  const parsed = Number(value);

  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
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
      `/news/hot${toQuery({ page: 1, page_size: 50, language: SOSOVALUE_NEWS_LANGUAGE })}`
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
  let lastError: unknown;

  for (const ticker of SOSOVALUE_INDEX_TICKERS) {
    try {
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
    } catch (error) {
      lastError = error;
    }
  }

  if (lastError) {
    throw lastError;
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
    const rateLimited = [snapshotResult, newsResult, indexResult].some(isRejectedRateLimit);

    const flow = scoreFlow(snapshot, ticker);
    const sentiment = news
      ? scoreSentiment(news)
      : {
          score: 52,
          detail:
            rateLimited
              ? "Neutral sentiment fallback; SoSoValue news was rate-limited"
              : "Neutral sentiment fallback after SoSoValue API error",
          news: []
        };
    const source = snapshot || news ? "live" : "error";
    const sourceError = getRejectedErrorMessage([snapshotResult, newsResult]);
    const indexError = getRejectedErrorMessage([indexResult]);
    const error =
      source === "error"
        ? sourceError ?? "SoSoValue calls failed"
        : indexError
          ? `SSI context: ${indexError}`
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
        source === "live"
          ? flow.detail
          : rateLimited
            ? `${flow.detail}; SoSoValue rate-limit fallback is active`
            : `${flow.detail}; SoSoValue fallback after API error`,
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
      flowDetail: `${fallback.detail}; ${
        isSosoRateLimitError(error)
          ? "SoSoValue rate-limit fallback is active"
          : "SoSoValue fallback after API error"
      }`,
      netFlowUsd: fallback.netFlowUsd,
      sentimentScore: 50,
      sentimentDetail: isSosoRateLimitError(error)
        ? "Neutral sentiment fallback; SoSoValue rate limit is cooling down"
        : "Neutral sentiment fallback after SoSoValue API error",
      news: [],
      error: message
    } satisfies SosoSignals;
  }
}

export async function getMacroContext(): Promise<MacroContext> {
  const asOf = new Date().toISOString();

  if (!getApiKey()) {
    return {
      source: "neutral",
      asOf,
      lookaheadDays: SOSOVALUE_MACRO_LOOKAHEAD_DAYS,
      nextEvents: [],
      history: [],
      detail: "Set SOSOVALUE_API_KEY for live SoSoValue macro calendar context."
    };
  }

  try {
    const days = await cached("soso:macro:events", 60_000, () =>
      fetchSoso<MacroEventResponse>("/macro/events")
    );
    const nextEvents = selectMacroEventDays(days, SOSOVALUE_MACRO_LOOKAHEAD_DAYS);
    const eventNames = uniqueEventNames(nextEvents).slice(0, SOSOVALUE_MACRO_HISTORY_EVENTS);
    const histories = await Promise.allSettled(
      eventNames.map((event) => getMacroHistory(event))
    );
    const history = histories.flatMap((result) =>
      result.status === "fulfilled" ? result.value : []
    );
    const source = nextEvents.length || history.length ? "live" : "neutral";

    return {
      source,
      asOf,
      lookaheadDays: SOSOVALUE_MACRO_LOOKAHEAD_DAYS,
      nextEvents,
      history,
      detail: buildMacroDetail(nextEvents, history)
    };
  } catch (error) {
    return {
      source: "error",
      asOf,
      lookaheadDays: SOSOVALUE_MACRO_LOOKAHEAD_DAYS,
      nextEvents: [],
      history: [],
      detail: isSosoRateLimitError(error)
        ? "Macro calendar paused while SoSoValue rate limit cools down."
        : "Macro calendar unavailable after SoSoValue API error.",
      error: error instanceof Error ? error.message : "Unknown SoSoValue macro error"
    };
  }
}

async function getMacroHistory(event: string): Promise<MacroHistoryPoint[]> {
  const rows = await cached(`soso:macro:history:${event.toLowerCase()}`, 60_000, () =>
    fetchSoso<MacroHistoryResponse>(
      `/macro/events/${encodeURIComponent(event)}/history${toQuery({
        limit: SOSOVALUE_MACRO_HISTORY_LIMIT
      })}`
    )
  );

  return rows
    .map((row) => toMacroHistoryPoint(event, row))
    .filter((row): row is MacroHistoryPoint => Boolean(row))
    .sort((left, right) => parseDayTimestamp(right.date) - parseDayTimestamp(left.date));
}

function selectMacroEventDays(days: MacroEventResponse, lookaheadDays: number): MacroEventDay[] {
  const today = startOfUtcDay(Date.now());
  const through = today + lookaheadDays * 24 * 60 * 60_000;

  return days
    .map(toMacroEventDay)
    .filter((day): day is MacroEventDay => Boolean(day))
    .filter((day) => {
      const timestamp = parseDayTimestamp(day.date);
      return timestamp >= today && timestamp <= through;
    })
    .sort((left, right) => parseDayTimestamp(left.date) - parseDayTimestamp(right.date))
    .slice(0, 6);
}

function toMacroEventDay(day: MacroEventResponse[number]) {
  const timestamp = parseDayTimestamp(day.date);
  const events = Array.isArray(day.events)
    ? Array.from(new Set(day.events.map((event) => event.trim()).filter(Boolean)))
    : [];

  if (!Number.isFinite(timestamp) || !events.length) {
    return undefined;
  }

  return {
    date: formatDay(timestamp),
    events
  } satisfies MacroEventDay;
}

function uniqueEventNames(days: MacroEventDay[]) {
  return Array.from(new Set(days.flatMap((day) => day.events)));
}

function toMacroHistoryPoint(
  event: string,
  row: MacroHistoryResponse[number]
): MacroHistoryPoint | undefined {
  const timestamp = parseDayTimestamp(row.date);

  if (!Number.isFinite(timestamp)) {
    return undefined;
  }

  const actual = optionalNumber(row.actual);
  const forecast = optionalNumber(row.forecast);
  const previous = optionalNumber(row.previous);
  const surprise =
    actual !== undefined && forecast !== undefined
      ? Number((actual - forecast).toFixed(4))
      : undefined;

  return {
    event,
    date: formatDay(timestamp),
    actual,
    forecast,
    previous,
    surprise,
    direction:
      surprise === undefined
        ? "unknown"
        : Math.abs(surprise) < 0.0001
          ? "inline"
          : surprise > 0
            ? "above"
            : "below"
  };
}

function buildMacroDetail(nextEvents: MacroEventDay[], history: MacroHistoryPoint[]) {
  if (!nextEvents.length && !history.length) {
    return `No SoSoValue macro events found in the next ${SOSOVALUE_MACRO_LOOKAHEAD_DAYS} days.`;
  }

  const next = nextEvents[0];
  const tracked = Array.from(new Set(history.map((item) => item.event))).slice(0, 3);

  return [
    next
      ? `${next.events.length} event${next.events.length === 1 ? "" : "s"} on ${next.date}`
      : undefined,
    tracked.length ? `history tracked for ${tracked.join(", ")}` : undefined
  ]
    .filter(Boolean)
    .join("; ");
}

function optionalNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseDayTimestamp(value: string | undefined) {
  if (!value) {
    return Number.NaN;
  }

  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);

  if (match) {
    return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }

  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? startOfUtcDay(parsed) : Number.NaN;
}

function startOfUtcDay(timestamp: number) {
  const date = new Date(timestamp);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function formatDay(timestamp: number) {
  return new Date(timestamp).toISOString().slice(0, 10);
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
