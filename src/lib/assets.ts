export type WatchedAsset = {
  symbol: string;
  name: string;
  sodexSymbol: string;
  sosoSymbol: string;
  accent: string;
};

export const WATCHED_ASSETS: WatchedAsset[] = [
  {
    symbol: "BTC",
    name: "Bitcoin",
    sodexSymbol: "vBTC_vUSDC",
    sosoSymbol: "BTC",
    accent: "#f7931a"
  },
  {
    symbol: "ETH",
    name: "Ethereum",
    sodexSymbol: "vETH_vUSDC",
    sosoSymbol: "ETH",
    accent: "#627eea"
  },
  {
    symbol: "SOL",
    name: "Solana",
    sodexSymbol: "vSOL_vUSDC",
    sosoSymbol: "SOL",
    accent: "#14f195"
  }
];

export function resolveAssets(symbols?: string[]): WatchedAsset[] {
  if (!symbols?.length) {
    return WATCHED_ASSETS;
  }

  const wanted = new Set(symbols.map((symbol) => symbol.trim().toUpperCase()));
  const matched = WATCHED_ASSETS.filter((asset) => wanted.has(asset.symbol));

  return matched.length ? matched : WATCHED_ASSETS;
}
