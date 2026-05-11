import type { ScorePoint } from "@/lib/types";

const MAX_POINTS = 96;
const history = new Map<string, ScorePoint[]>();

export function appendScore(symbol: string, score: number, now = new Date()) {
  const points = history.get(symbol) ?? seedHistory(score, now);
  const last = points.at(-1);
  const at = now.toISOString();

  if (!last || Date.parse(at) - Date.parse(last.at) > 20_000) {
    points.push({ at, score });
  } else {
    last.score = score;
    last.at = at;
  }

  history.set(symbol, points.slice(-MAX_POINTS));
  return history.get(symbol) ?? points;
}

export function getPreviousScore(symbol: string, fallback: number) {
  const points = history.get(symbol);
  return points?.at(-1)?.score ?? fallback;
}

function seedHistory(score: number, now: Date) {
  return Array.from({ length: 24 }, (_, index) => {
    const minutesAgo = (23 - index) * 30;
    const drift = Math.sin(index / 3) * 5 + Math.cos(index / 5) * 3;

    return {
      at: new Date(now.getTime() - minutesAgo * 60_000).toISOString(),
      score: Math.max(1, Math.min(99, Math.round(score + drift)))
    };
  });
}
