import { LIQSENTRY_WATCHLIST } from "@/lib/config";

export type WatchedAsset = {
  symbol: string;
  name: string;
  sodexSymbol: string;
  sosoSymbol: string;
  accent: string;
};

const SUPPORTED_ASSETS: WatchedAsset[] = [
  {
    symbol: "BTC",
    name: "Bitcoin",
    sodexSymbol: "vBTC_vUSDC",
    sosoSymbol: "BTC",
    accent: "oklch(72% 0.18 55)"
  },
  {
    symbol: "ETH",
    name: "Ethereum",
    sodexSymbol: "vETH_vUSDC",
    sosoSymbol: "ETH",
    accent: "oklch(58% 0.16 262)"
  },
  {
    symbol: "SOL",
    name: "Solana",
    sodexSymbol: "vSOL_vUSDC",
    sosoSymbol: "SOL",
    accent: "oklch(74% 0.18 158)"
  }
];

const ACTIVE_ASSETS = SUPPORTED_ASSETS.filter((asset) =>
  LIQSENTRY_WATCHLIST.includes(asset.symbol)
);

export const WATCHED_ASSETS = ACTIVE_ASSETS.length ? ACTIVE_ASSETS : SUPPORTED_ASSETS;

export const WATCHED_ASSET_SYMBOLS = WATCHED_ASSETS.map((asset) => asset.symbol);

export function resolveAssets(symbols?: string[]): WatchedAsset[] {
  if (!symbols?.length) {
    return WATCHED_ASSETS;
  }

  const wanted = new Set(normalizeAssetSymbols(symbols));
  return WATCHED_ASSETS.filter((asset) => wanted.has(asset.symbol));
}

export function normalizeAssetSymbols(symbols: string[]) {
  return Array.from(
    new Set(symbols.map((symbol) => symbol.trim().toUpperCase()).filter(Boolean))
  );
}

export function getUnsupportedAssetSymbols(symbols: string[]) {
  const supported = new Set(WATCHED_ASSET_SYMBOLS);

  return normalizeAssetSymbols(symbols).filter((symbol) => !supported.has(symbol));
}
