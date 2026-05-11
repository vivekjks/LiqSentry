import type { ScorePoint } from "@/lib/types";

type HistoryLineProps = {
  points: ScorePoint[];
};

export function HistoryLine({ points }: HistoryLineProps) {
  const width = 640;
  const height = 180;
  const padding = 12;
  const safePoints = points.length > 1 ? points : seedPoints(points[0]?.score ?? 50);
  const maxIndex = Math.max(1, safePoints.length - 1);
  const path = safePoints
    .map((point, index) => {
      const x = padding + (index / maxIndex) * (width - padding * 2);
      const y = padding + ((100 - point.score) / 100) * (height - padding * 2);
      return `${index === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
  const area = `${path} L ${width - padding} ${height - padding} L ${padding} ${
    height - padding
  } Z`;

  return (
    <svg
      className="history-line"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="24 hour liquidity score history"
    >
      <defs>
        <linearGradient id="score-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#10b981" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
        </linearGradient>
      </defs>
      <line x1="0" x2={width} y1="72" y2="72" className="history-guide safe" />
      <line x1="0" x2={width} y1="108" y2="108" className="history-guide watch" />
      <path d={area} className="history-area" />
      <path d={path} className="history-path" />
    </svg>
  );
}

function seedPoints(score: number): ScorePoint[] {
  return Array.from({ length: 8 }, (_, index) => ({
    at: new Date(Date.now() - (8 - index) * 30 * 60_000).toISOString(),
    score
  }));
}
