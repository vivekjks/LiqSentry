import { estimateExecution } from "../src/lib/execution";
import { calculateLiquidityGapScore, getStatus, SCORE_WEIGHTS } from "../src/lib/model";
import type { DepthBar } from "../src/lib/types";

function levels(mid: number, depthUsd: number, count = 8): DepthBar[] {
  return Array.from({ length: count }, (_, index) => {
    const price = mid * (1 + index * 0.0005);
    const notional = depthUsd / count;

    return {
      price,
      quantity: notional / price,
      notional
    };
  });
}

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

const deepBook = estimateExecution({
  bids: levels(99.9, 2_000_000).map((level, index) => ({
    ...level,
    price: 99.9 * (1 - index * 0.0005)
  })),
  asks: levels(100.1, 2_000_000),
  midPrice: 100,
  notionalUsd: 100_000,
  warnBps: 35,
  alertBps: 120
});

const thinBook = estimateExecution({
  bids: levels(99.5, 25_000).map((level, index) => ({
    ...level,
    price: 99.5 * (1 - index * 0.004)
  })),
  asks: levels(101, 25_000).map((level, index) => ({
    ...level,
    price: 101 * (1 + index * 0.004)
  })),
  midPrice: 100,
  notionalUsd: 100_000,
  warnBps: 35,
  alertBps: 120
});

assert(getStatus(18) === "Alert", "Scores below 20 must be Alert");
assert(getStatus(28) === "Watch", "Scores from 20 to 39 must be Watch");
assert(getStatus(60) === "Safe", "Scores at 40 or above must be Safe");
assert(
  Math.abs(Object.values(SCORE_WEIGHTS).reduce((total, weight) => total + weight, 0) - 1) <
    Number.EPSILON,
  "Score weights must sum to 1"
);
assert(
  calculateLiquidityGapScore({
    depth: 100,
    spread: 100,
    flow: 50,
    sentiment: 50
  }) === 80,
  "Balanced liquid market score regression failed"
);
assert(
  calculateLiquidityGapScore({
    depth: 100,
    spread: 100,
    flow: 200,
    sentiment: 100
  }) === 100,
  "Final liquidity score must clamp to 100"
);
assert(deepBook.risk === "Pass", "Deep book should pass the execution test");
assert(thinBook.risk === "Fail", "Thin book should fail the execution test");

console.log(
  JSON.stringify(
    {
      ok: true,
      checks: {
        thresholds: "pass",
        formula: {
          weights: "pass",
          balancedLiquidMarketScore: calculateLiquidityGapScore({
            depth: 100,
            spread: 100,
            flow: 50,
            sentiment: 50
          }),
          clamp: "pass"
        },
        deepBook,
        thinBook
      }
    },
    null,
    2
  )
);
