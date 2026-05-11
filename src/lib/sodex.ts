import { SODEX_SPOT_REST_URL } from "@/lib/config";
import { fetchJson, toQuery } from "@/lib/http";
import type { SodexOrderBook, SodexTicker, SodexTrade } from "@/lib/types";

type SodexResponse<T> = {
  code: number;
  message?: string;
  timestamp: number;
  data: T;
};

async function fetchSodex<T>(path: string) {
  const response = await fetchJson<SodexResponse<T>>(`${SODEX_SPOT_REST_URL}${path}`, {
    upstream: "SoDEX"
  });

  if (response.code !== 0) {
    throw new Error(response.message ?? `SoDEX returned code ${response.code}`);
  }

  return response.data;
}

export function getOrderBook(symbol: string, limit = 40) {
  return fetchSodex<SodexOrderBook>(
    `/markets/${symbol}/orderbook${toQuery({ limit })}`
  );
}

export function getRecentTrades(symbol: string, limit = 80) {
  return fetchSodex<SodexTrade[]>(`/markets/${symbol}/trades${toQuery({ limit })}`);
}

export async function getTicker(symbol: string) {
  const tickers = await fetchSodex<SodexTicker[]>(
    `/markets/tickers${toQuery({ symbol })}`
  );

  return tickers.find((ticker) => ticker.symbol === symbol) ?? tickers[0];
}
