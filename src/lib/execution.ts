import type { DepthBar, ExecutionRisk, ExecutionValidation } from "@/lib/types";

type ExecutionInput = {
  bids: DepthBar[];
  asks: DepthBar[];
  midPrice: number;
  notionalUsd: number;
  warnBps: number;
  alertBps: number;
};

export function estimateExecution({
  bids,
  asks,
  midPrice,
  notionalUsd,
  warnBps,
  alertBps
}: ExecutionInput): ExecutionValidation {
  const buy = consumeBookSide(asks, midPrice, notionalUsd, "buy");
  const sell = consumeBookSide(bids, midPrice, notionalUsd, "sell");
  const worstSlippageBps = Math.max(buy.slippageBps, sell.slippageBps);
  const worstFillPct = Math.min(buy.fillPct, sell.fillPct);
  const risk = getExecutionRisk(worstSlippageBps, worstFillPct, warnBps, alertBps);

  return {
    notionalUsd,
    buySlippageBps: Math.round(buy.slippageBps),
    sellSlippageBps: Math.round(sell.slippageBps),
    buyFillPct: Math.round(buy.fillPct),
    sellFillPct: Math.round(sell.fillPct),
    risk,
    detail:
      risk === "Pass"
        ? "Both sides fill the test size within the slippage guardrail."
        : risk === "Degraded"
          ? "The test size fills, but slippage is approaching the warning band."
          : "The book cannot fill the test size cleanly inside the alert guardrail."
  };
}

function consumeBookSide(
  levels: DepthBar[],
  midPrice: number,
  notionalUsd: number,
  side: "buy" | "sell"
) {
  if (midPrice <= 0 || notionalUsd <= 0) {
    return { slippageBps: 10_000, fillPct: 0 };
  }

  let remainingUsd = notionalUsd;
  let filledUsd = 0;
  let baseQuantity = 0;

  for (const level of levels) {
    if (remainingUsd <= 0) {
      break;
    }

    const levelNotional = level.price * level.quantity;
    const fillUsd = Math.min(remainingUsd, levelNotional);

    filledUsd += fillUsd;
    baseQuantity += fillUsd / level.price;
    remainingUsd -= fillUsd;
  }

  if (filledUsd <= 0 || baseQuantity <= 0) {
    return { slippageBps: 10_000, fillPct: 0 };
  }

  const averagePrice = filledUsd / baseQuantity;
  const rawSlippage =
    side === "buy"
      ? ((averagePrice - midPrice) / midPrice) * 10_000
      : ((midPrice - averagePrice) / midPrice) * 10_000;

  return {
    slippageBps: Math.max(0, rawSlippage),
    fillPct: Math.max(0, Math.min(100, (filledUsd / notionalUsd) * 100))
  };
}

function getExecutionRisk(
  worstSlippageBps: number,
  worstFillPct: number,
  warnBps: number,
  alertBps: number
): ExecutionRisk {
  if (worstFillPct < 100 || worstSlippageBps >= alertBps) {
    return "Fail";
  }

  if (worstSlippageBps >= warnBps) {
    return "Degraded";
  }

  return "Pass";
}
