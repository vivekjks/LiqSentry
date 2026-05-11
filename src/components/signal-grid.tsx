import type { AssetScore } from "@/lib/types";

type SignalGridProps = {
  asset: AssetScore;
};

export function SignalGrid({ asset }: SignalGridProps) {
  return (
    <div className="signal-grid">
      {Object.entries(asset.signals).map(([key, signal]) => (
        <div className="signal-tile" key={key}>
          <div>
            <span className="signal-label">{signal.label}</span>
            <strong>{signal.score}</strong>
          </div>
          <div className="mini-meter" aria-hidden>
            <span style={{ width: `${signal.score}%` }} />
          </div>
          <p>{signal.value}</p>
          <small>{signal.detail}</small>
        </div>
      ))}
    </div>
  );
}
