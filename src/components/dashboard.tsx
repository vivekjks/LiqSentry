"use client";

import {
  Activity,
  Bell,
  Database,
  RefreshCw,
  RadioTower,
  ShieldCheck,
  TrendingDown,
  Wifi
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { DepthChart } from "@/components/depth-chart";
import { HistoryLine } from "@/components/history-line";
import { SignalGrid } from "@/components/signal-grid";
import { StatusPill } from "@/components/status-pill";
import type { AssetScore, DashboardSnapshot } from "@/lib/types";

type DashboardProps = {
  initialSnapshot: DashboardSnapshot;
};

export function Dashboard({ initialSnapshot }: DashboardProps) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [selectedSymbol, setSelectedSymbol] = useState(initialSnapshot.assets[0]?.symbol ?? "BTC");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectedAsset =
    snapshot.assets.find((asset) => asset.symbol === selectedSymbol) ?? snapshot.assets[0];
  const secondsToRefresh = Math.round(snapshot.pollIntervalMs / 1_000);

  useEffect(() => {
    let disposed = false;

    async function refresh() {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch("/api/scores", { cache: "no-store" });

        if (!response.ok) {
          throw new Error(`Score endpoint returned ${response.status}`);
        }

        const nextSnapshot = (await response.json()) as DashboardSnapshot;

        if (!disposed) {
          setSnapshot(nextSnapshot);
        }
      } catch (refreshError) {
        if (!disposed) {
          setError(
            refreshError instanceof Error ? refreshError.message : "Unable to refresh scores"
          );
        }
      } finally {
        if (!disposed) {
          setLoading(false);
        }
      }
    }

    const interval = window.setInterval(refresh, snapshot.pollIntervalMs);
    return () => {
      disposed = true;
      window.clearInterval(interval);
    };
  }, [snapshot.pollIntervalMs]);

  const safest = useMemo(
    () => [...snapshot.assets].sort((a, b) => b.score - a.score)[0],
    [snapshot.assets]
  );
  const thinnest = useMemo(
    () => [...snapshot.assets].sort((a, b) => a.score - b.score)[0],
    [snapshot.assets]
  );

  if (!selectedAsset) {
    return <main className="app-shell">No assets configured.</main>;
  }

  return (
    <main className="app-shell">
      <section className="hero-band">
        <nav className="topbar" aria-label="Application">
          <div className="brand-mark">
            <ShieldCheck aria-hidden size={20} />
            <span>LiqSentry</span>
          </div>
          <div className="source-strip">
            <span>
              <RadioTower aria-hidden size={14} />
              SoDEX {snapshot.environment}
            </span>
            <span>
              <Database aria-hidden size={14} />
              SoSoValue {snapshot.sosoEnabled ? "live" : "env needed"}
            </span>
          </div>
        </nav>

        <div className="hero-grid">
          <div className="hero-copy">
            <span className="eyebrow">On-chain liquidity sentry</span>
            <h1>Real-time liquidity health before the spread bites.</h1>
            <p>
              LiqSentry combines SoDEX orderbook depth with SoSoValue flow and news
              signals into one Liquidity Gap Score every 30 seconds.
            </p>
          </div>

          <div className="score-preview" data-testid="score-preview">
            {snapshot.assets.map((asset) => (
              <AssetScoreButton
                asset={asset}
                isSelected={asset.symbol === selectedAsset.symbol}
                key={asset.symbol}
                onSelect={() => setSelectedSymbol(asset.symbol)}
              />
            ))}
          </div>
        </div>
      </section>

      <section className="summary-band" aria-label="Market summary">
        <Metric
          icon={<Activity aria-hidden size={18} />}
          label="Best health"
          value={`${safest?.symbol ?? "--"} ${safest?.score ?? "--"}`}
        />
        <Metric
          icon={<TrendingDown aria-hidden size={18} />}
          label="Thin watch"
          value={`${thinnest?.symbol ?? "--"} ${thinnest?.score ?? "--"}`}
        />
        <Metric
          icon={<Wifi aria-hidden size={18} />}
          label="Refresh"
          value={`${secondsToRefresh}s`}
        />
        <Metric
          icon={<Bell aria-hidden size={18} />}
          label="Alerts"
          value={String(snapshot.alerts.length)}
        />
      </section>

      <section className="workspace-grid">
        <div className="asset-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">{selectedAsset.sodexSymbol}</span>
              <h2>{selectedAsset.name} liquidity</h2>
            </div>
            <StatusPill status={selectedAsset.status} />
          </div>

          <div className="main-score">
            <span>{selectedAsset.score}</span>
            <div className="health-meter" aria-label={`${selectedAsset.score} score`}>
              <i style={{ width: `${selectedAsset.score}%` }} />
            </div>
          </div>

          <SignalGrid asset={selectedAsset} />
        </div>

        <div className="asset-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">SoDEX orderbook</span>
              <h2>Depth profile</h2>
            </div>
            <span className="block-tag">Block {selectedAsset.blockHeight ?? "--"}</span>
          </div>
          <DepthChart asset={selectedAsset} />
        </div>

        <div className="asset-panel wide-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">Score replay</span>
              <h2>24 hour pressure line</h2>
            </div>
            <span className="block-tag">Last {formatTime(snapshot.asOf)}</span>
          </div>
          <HistoryLine points={selectedAsset.history} />
        </div>

        <div className="asset-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">Alert log</span>
              <h2>Current warnings</h2>
            </div>
            <RefreshCw aria-hidden className={loading ? "spin" : ""} size={18} />
          </div>
          {error ? <p className="error-text">{error}</p> : null}
          <div className="alert-list">
            {snapshot.alerts.length ? (
              snapshot.alerts.map((alert) => (
                <div className={`alert-row ${alert.severity.toLowerCase()}`} key={alert.id}>
                  <strong>{alert.asset}</strong>
                  <span>{alert.message}</span>
                </div>
              ))
            ) : (
              <div className="quiet-state">No active liquidity alerts.</div>
            )}
          </div>
        </div>

        <div className="asset-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">SoSoValue feed</span>
              <h2>Recent context</h2>
            </div>
            <span className={`source-dot ${selectedAsset.source.soso}`} />
          </div>
          <div className="news-list">
            {selectedAsset.news.length ? (
              selectedAsset.news.slice(0, 4).map((item) => (
                <a href={item.url} key={`${item.title}-${item.releasedAt}`} target="_blank">
                  {item.title}
                </a>
              ))
            ) : (
              <div className="quiet-state">Set SOSOVALUE_API_KEY for live news context.</div>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}

function AssetScoreButton({
  asset,
  isSelected,
  onSelect
}: {
  asset: AssetScore;
  isSelected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      className={`asset-score ${isSelected ? "selected" : ""}`}
      onClick={onSelect}
      style={{ "--asset-color": asset.accent } as React.CSSProperties}
      type="button"
    >
      <span>{asset.symbol}</span>
      <strong>{asset.score}</strong>
      <StatusPill status={asset.status} />
    </button>
  );
}

function Metric({
  icon,
  label,
  value
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="metric">
      {icon}
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("en", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).format(new Date(value));
}
