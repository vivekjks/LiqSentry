import type { AssetScore } from "@/lib/types";

type DepthChartProps = {
  asset: AssetScore;
};

export function DepthChart({ asset }: DepthChartProps) {
  const maxNotional = Math.max(
    1,
    ...asset.orderbook.bids.map((level) => level.notional),
    ...asset.orderbook.asks.map((level) => level.notional)
  );
  const bids = asset.orderbook.bids.slice(0, 8);
  const asks = asset.orderbook.asks.slice(0, 8);

  return (
    <div className="depth-chart" data-testid="depth-chart">
      <div className="depth-column">
        <div className="depth-heading">Bids</div>
        {bids.map((level) => (
          <DepthRow
            key={`${asset.symbol}-bid-${level.price}`}
            level={level}
            maxNotional={maxNotional}
            side="bid"
          />
        ))}
      </div>
      <div className="book-divider" />
      <div className="depth-column">
        <div className="depth-heading">Asks</div>
        {asks.map((level) => (
          <DepthRow
            key={`${asset.symbol}-ask-${level.price}`}
            level={level}
            maxNotional={maxNotional}
            side="ask"
          />
        ))}
      </div>
    </div>
  );
}

function DepthRow({
  level,
  maxNotional,
  side
}: {
  level: AssetScore["orderbook"]["bids"][number];
  maxNotional: number;
  side: "bid" | "ask";
}) {
  const width = Math.max(4, (level.notional / maxNotional) * 100);

  return (
    <div className={`depth-row ${side}`}>
      <span className="depth-price">{formatPrice(level.price)}</span>
      <span className="depth-size">{formatQuantity(level.quantity)}</span>
      <span className="depth-fill" style={{ width: `${width}%` }} />
    </div>
  );
}

function formatPrice(value: number) {
  if (value >= 1_000) {
    return value.toLocaleString("en-US", { maximumFractionDigits: 1 });
  }

  if (value >= 1) {
    return value.toLocaleString("en-US", { maximumFractionDigits: 4 });
  }

  return value.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}

function formatQuantity(value: number) {
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1)}K`;
  }

  return value.toLocaleString("en-US", { maximumFractionDigits: 5 });
}
