import { ALERT_HISTORY_LIMIT, SCORE_HISTORY_LIMIT } from "@/lib/config";
import type { AlertItem, ScorePoint } from "@/lib/types";

const history = new Map<string, ScorePoint[]>();
const alerts: AlertItem[] = [];

export function appendScore(symbol: string, score: number, now = new Date()) {
  const points = history.get(symbol) ?? [];
  const last = points.at(-1);
  const at = now.toISOString();

  if (!last || Date.parse(at) - Date.parse(last.at) > 20_000) {
    points.push({ at, score });
  } else {
    last.score = score;
    last.at = at;
  }

  history.set(symbol, points.slice(-SCORE_HISTORY_LIMIT));
  return history.get(symbol) ?? points;
}

export function getPreviousScore(symbol: string, fallback: number) {
  const points = history.get(symbol);
  return points?.at(-1)?.score ?? fallback;
}

export function getScoreHistory(symbol: string) {
  return history.get(symbol) ?? [];
}

export function appendAlerts(items: AlertItem[]) {
  if (!items.length) {
    return alerts;
  }

  alerts.unshift(...items);
  alerts.splice(ALERT_HISTORY_LIMIT);
  return alerts;
}

export function getAlertHistory(limit = ALERT_HISTORY_LIMIT) {
  return alerts.slice(0, limit);
}
