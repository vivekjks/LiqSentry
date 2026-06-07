"""Wave 2 reference formula for LiqSentry's Liquidity Gap Score."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class Signals:
    bid_depth_usd: float
    ask_depth_usd: float
    spread_bps: float
    change_pct_24h: float
    turnover_24h: float
    news_sentiment: float


def clamp(value: float, low: float = 0.0, high: float = 100.0) -> float:
    return max(low, min(high, value))


def depth_score(bid_depth_usd: float, ask_depth_usd: float) -> float:
    total = bid_depth_usd + ask_depth_usd
    balance = min(bid_depth_usd, ask_depth_usd) / max(bid_depth_usd, ask_depth_usd, 1)
    value = min(1, __import__("math").log10(total + 1) / 5.5)
    return clamp(100 * value * (0.65 + 0.35 * balance))


def spread_score(spread_bps: float) -> float:
    return clamp(100 - (spread_bps / 180) * 100)


def normalize_percent(value: float) -> float:
    return value * 100 if abs(value) <= 1 else value


def flow_score(change_pct_24h: float, turnover_24h: float) -> float:
    import math

    change_pct = normalize_percent(change_pct_24h)
    volume_confidence = min(1, max(0.2, math.log10(turnover_24h + 1) / 10))
    return clamp(50 + change_pct * 4 * volume_confidence)


def liquidity_gap_score(signals: Signals) -> int:
    score = (
        depth_score(signals.bid_depth_usd, signals.ask_depth_usd) * 0.35
        + spread_score(signals.spread_bps) * 0.25
        + flow_score(signals.change_pct_24h, signals.turnover_24h) * 0.25
        + clamp(signals.news_sentiment) * 0.15
    )
    return round(score)


def status(score: int) -> str:
    if score < 20:
        return "Alert"
    if score < 40:
        return "Watch"
    return "Safe"


if __name__ == "__main__":
    sample = Signals(185_000, 172_000, 12, 0.8, 30_000_000, 62)
    sample_score = liquidity_gap_score(sample)
    print({"score": sample_score, "status": status(sample_score)})
