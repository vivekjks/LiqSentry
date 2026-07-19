export type SodexEnvironment = "testnet" | "mainnet";

function readNumber(
  name: string,
  fallback: number,
  minimum = 0,
  maximum = Number.POSITIVE_INFINITY
) {
  const raw = process.env[name]?.trim();

  if (!raw) {
    return fallback;
  }

  const parsed = Number(raw);

  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return Math.min(maximum, Math.max(minimum, parsed));
}

function readString(name: string) {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

function readBaseUrl(name: string, fallback: string) {
  return (readString(name) ?? fallback).replace(/\/+$/, "");
}

function readList(name: string, fallback: string[]) {
  const value = readString(name);

  if (!value) {
    return fallback;
  }

  const items = value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  return items.length ? items : fallback;
}

function readEnum<T extends string>(name: string, allowed: readonly T[], fallback: T) {
  const value = readString(name)?.toLowerCase() as T | undefined;

  return value && allowed.includes(value) ? value : fallback;
}

const SOSOVALUE_LANGUAGES = [
  "en",
  "zh",
  "tc",
  "ja",
  "vi",
  "es",
  "pt",
  "ru",
  "tr",
  "fr"
] as const;

export const POLL_INTERVAL_MS = readNumber("POLL_INTERVAL_MS", 30_000, 5_000);

export const SOSOVALUE_BASE_URL = readBaseUrl(
  "SOSOVALUE_BASE_URL",
  "https://openapi.sosovalue.com/openapi/v1"
);
export const SOSOVALUE_NEWS_LANGUAGE = readEnum(
  "SOSOVALUE_NEWS_LANGUAGE",
  SOSOVALUE_LANGUAGES,
  "en"
);

export const SODEX_ENV: SodexEnvironment =
  process.env.SODEX_ENV === "mainnet" ? "mainnet" : "testnet";

export const SODEX_SPOT_REST_URL = readBaseUrl(
  "SODEX_SPOT_REST_URL",
  SODEX_ENV === "mainnet"
    ? "https://mainnet-gw.sodex.dev/api/v1/spot"
    : "https://testnet-gw.sodex.dev/api/v1/spot"
);

export const REQUEST_TIMEOUT_MS = readNumber("REQUEST_TIMEOUT_MS", 8_000, 1_000);
export const SODEX_ORDERBOOK_LIMIT = readNumber("SODEX_ORDERBOOK_LIMIT", 200, 10, 1_000);
export const SCORE_CACHE_TTL_MS = readNumber(
  "SCORE_CACHE_TTL_MS",
  Math.max(POLL_INTERVAL_MS * 2, 60_000),
  POLL_INTERVAL_MS
);
export const SCORE_HISTORY_LIMIT = readNumber("SCORE_HISTORY_LIMIT", 288, 2);
export const ALERT_HISTORY_LIMIT = readNumber("ALERT_HISTORY_LIMIT", 50, 1);
export const ALERT_COOLDOWN_MS = readNumber("ALERT_COOLDOWN_MS", 15 * 60_000, 30_000);
export const EXECUTION_TEST_NOTIONAL_USD = readNumber(
  "EXECUTION_TEST_NOTIONAL_USD",
  100_000,
  1_000
);
export const SLIPPAGE_WARN_BPS = readNumber("SLIPPAGE_WARN_BPS", 35, 1);
export const SLIPPAGE_ALERT_BPS = readNumber("SLIPPAGE_ALERT_BPS", 120, 5);
export const FORCE_REFRESH_COOLDOWN_MS = readNumber(
  "FORCE_REFRESH_COOLDOWN_MS",
  15_000,
  1_000
);
export const FORCE_REFRESH_MAX_PER_MINUTE = readNumber(
  "FORCE_REFRESH_MAX_PER_MINUTE",
  4,
  1,
  60
);
export const STORAGE_RETRY_MS = readNumber("STORAGE_RETRY_MS", 60_000, 5_000);
export const SOSO_STALE_FALLBACK_MS = readNumber(
  "SOSO_STALE_FALLBACK_MS",
  6 * 60 * 60_000,
  60_000
);
export const SOSOVALUE_RATE_LIMIT_COOLDOWN_MS = readNumber(
  "SOSOVALUE_RATE_LIMIT_COOLDOWN_MS",
  60_000,
  1_000,
  5 * 60_000
);
export const SOSOVALUE_MAX_REQUESTS_PER_MINUTE = readNumber(
  "SOSOVALUE_MAX_REQUESTS_PER_MINUTE",
  18,
  1,
  20
);
export const SOSOVALUE_MACRO_LOOKAHEAD_DAYS = readNumber(
  "SOSOVALUE_MACRO_LOOKAHEAD_DAYS",
  14,
  1,
  90
);
export const SOSOVALUE_MACRO_HISTORY_LIMIT = readNumber(
  "SOSOVALUE_MACRO_HISTORY_LIMIT",
  6,
  1,
  100
);
export const SOSOVALUE_MACRO_HISTORY_EVENTS = readNumber(
  "SOSOVALUE_MACRO_HISTORY_EVENTS",
  3,
  0,
  10
);
export const LIQSENTRY_WATCHLIST = readList("LIQSENTRY_WATCHLIST", [
  "BTC",
  "ETH",
  "SOL"
]).map((symbol) => symbol.toUpperCase());
export const REDIS_URL =
  readString("REDIS_URL") ?? readString("KV_URL") ?? readString("UPSTASH_REDIS_URL");
const EXPLICIT_DATABASE_URL = readString("DATABASE_URL");
const VERCEL_POSTGRES_URL =
  readString("POSTGRES_URL") ??
  readString("POSTGRES_PRISMA_URL") ??
  readString("POSTGRES_URL_NON_POOLING");
export const DATABASE_URL = EXPLICIT_DATABASE_URL ?? VERCEL_POSTGRES_URL;
export const DATABASE_SSL =
  process.env.DATABASE_SSL === "true" || (!EXPLICIT_DATABASE_URL && Boolean(VERCEL_POSTGRES_URL));
export const LIQSENTRY_REFRESH_SECRET = readString("LIQSENTRY_REFRESH_SECRET");
export const CRON_SECRET = readString("CRON_SECRET");
export const TELEGRAM_BOT_TOKEN = readString("TELEGRAM_BOT_TOKEN");
export const TELEGRAM_CHAT_ID = readString("TELEGRAM_CHAT_ID");
export const TELEGRAM_API_BASE_URL = readBaseUrl(
  "TELEGRAM_API_BASE_URL",
  "https://api.telegram.org"
);
export const SOSOVALUE_INDEX_TICKERS = readList("SOSOVALUE_INDEX_TICKERS", [
  "ssimag7",
  "ssilayer1"
]);

export function hasSosoApiKey() {
  return Boolean(process.env.SOSOVALUE_API_KEY?.trim());
}
