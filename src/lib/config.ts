export type SodexEnvironment = "testnet" | "mainnet";

export const POLL_INTERVAL_MS = Number(process.env.POLL_INTERVAL_MS ?? 30_000);

export const SOSOVALUE_BASE_URL =
  process.env.SOSOVALUE_BASE_URL ?? "https://openapi.sosovalue.com/openapi/v1";

export const SODEX_ENV: SodexEnvironment =
  process.env.SODEX_ENV === "mainnet" ? "mainnet" : "testnet";

export const SODEX_SPOT_REST_URL =
  process.env.SODEX_SPOT_REST_URL ??
  (SODEX_ENV === "mainnet"
    ? "https://mainnet-gw.sodex.dev/api/v1/spot"
    : "https://testnet-gw.sodex.dev/api/v1/spot");

export const REQUEST_TIMEOUT_MS = 8_000;

export function hasSosoApiKey() {
  return Boolean(process.env.SOSOVALUE_API_KEY?.trim());
}
