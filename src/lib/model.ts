import type { LiquidityStatus, ScoreModel } from "@/lib/types";

export const SCORE_VERSION = "wave2.0";
export const DEPTH_BAND_BPS = 200;
export const SPREAD_DANGER_BPS = 180;

export const SCORE_WEIGHTS = {
  depth: 0.35,
  spread: 0.25,
  flow: 0.25,
  sentiment: 0.15
} as const;

export const SCORE_THRESHOLDS: ScoreModel["thresholds"] = [
  {
    status: "Alert",
    minScore: 0,
    maxScore: 19,
    meaning: "Execution risk is high; liquidity is thin or one-sided."
  },
  {
    status: "Watch",
    minScore: 20,
    maxScore: 39,
    meaning: "Liquidity is usable but fragile; confirm spread and depth before sizing."
  },
  {
    status: "Safe",
    minScore: 40,
    maxScore: 100,
    meaning: "Orderbook and market context are healthy enough for normal monitoring."
  }
];

export type ScoreInput = {
  depth: number;
  spread: number;
  flow: number;
  sentiment: number;
};

export function buildScoreModel({
  executionTestNotionalUsd,
  slippageWarnBps,
  slippageAlertBps
}: {
  executionTestNotionalUsd: number;
  slippageWarnBps: number;
  slippageAlertBps: number;
}): ScoreModel {
  return {
    version: SCORE_VERSION,
    depthBandBps: DEPTH_BAND_BPS,
    spreadDangerBps: SPREAD_DANGER_BPS,
    weights: SCORE_WEIGHTS,
    thresholds: SCORE_THRESHOLDS,
    executionTestNotionalUsd,
    slippageWarnBps,
    slippageAlertBps
  };
}

export function calculateLiquidityGapScore(input: ScoreInput) {
  const weighted =
    input.depth * SCORE_WEIGHTS.depth +
    input.spread * SCORE_WEIGHTS.spread +
    input.flow * SCORE_WEIGHTS.flow +
    input.sentiment * SCORE_WEIGHTS.sentiment;

  return Math.round(clampScore(weighted));
}

export function getStatus(score: number): LiquidityStatus {
  if (score < 20) {
    return "Alert";
  }

  if (score < 40) {
    return "Watch";
  }

  return "Safe";
}

export function clampScore(value: number) {
  return Math.min(100, Math.max(0, value));
}
