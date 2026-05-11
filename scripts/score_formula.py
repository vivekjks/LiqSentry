"""Wave 1 reference formula for LiqSentry's Liquidity Gap Score."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class Signals:
    bid_depth_usd: float
    ask_depth_usd: float
    spread_bps: float
    net_flow_usd: float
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


def flow_score(net_flow_usd: float) -> float:
    scale = 1_000_000
    return clamp(50 + (net_flow_usd / scale) * 20)


def liquidity_gap_score(signals: Signals) -> int:
    score = (
        depth_score(signals.bid_depth_usd, signals.ask_depth_usd) * 0.35
        + spread_score(signals.spread_bps) * 0.25
        + flow_score(signals.net_flow_usd) * 0.25
        + clamp(signals.news_sentiment) * 0.15
    )
    return round(score)


if __name__ == "__main__":
    sample = Signals(185_000, 172_000, 12, 240_000, 62)
    print(liquidity_gap_score(sample))
