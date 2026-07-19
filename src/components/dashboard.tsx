"use client";

import {
  Activity,
  Bell,
  CalendarClock,
  Clipboard,
  Database,
  ExternalLink,
  Gauge,
  LineChart,
  RefreshCw,
  RadioTower,
  Server,
  ShieldCheck,
  TrendingDown,
  Wifi
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { DepthChart } from "@/components/depth-chart";
import { HistoryLine } from "@/components/history-line";
import { SignalGrid } from "@/components/signal-grid";
import { StatusPill } from "@/components/status-pill";
import type { AssetScore, DashboardSnapshot, MacroContext } from "@/lib/types";

type DashboardProps = {
  initialSnapshot: DashboardSnapshot;
  initialView?: ViewMode;
};

type ViewMode = "overview" | "execution" | "context";

const VIEWS: Array<{ id: ViewMode; href: string; label: string; icon: React.ReactNode }> = [
  { id: "overview", href: "/", label: "Overview", icon: <LineChart aria-hidden size={16} /> },
  { id: "execution", href: "/execution", label: "Execution", icon: <Gauge aria-hidden size={16} /> },
  { id: "context", href: "/context", label: "Context", icon: <Server aria-hidden size={16} /> }
];

const PAGE_COPY: Record<ViewMode, { eyebrow: string; title: string; description: string }> = {
  overview: {
    eyebrow: "Live liquidity desk",
    title: "Liquidity risk, scored and monitored.",
    description:
      "A real-time read of SoDEX book depth, spread pressure, market flow, and score history for the assets on watch."
  },
  execution: {
    eyebrow: "Execution validation",
    title: "Know whether the book can fill your size.",
    description:
      "Buy and sell slippage checks turn the Liquidity Gap Score into a practical fill-quality guardrail."
  },
  context: {
    eyebrow: "Market context",
    title: "Signals, index baskets, and alerts in one trail.",
    description:
      "SoSoValue news, SSI constituent context, and persisted warnings show why the score is moving."
  }
};

export function Dashboard({ initialSnapshot, initialView = "overview" }: DashboardProps) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [selectedSymbol, setSelectedSymbol] = useState(initialSnapshot.assets[0]?.symbol ?? "BTC");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copyResetTimer = useRef<number | undefined>(undefined);
  const selectedAsset =
    snapshot.assets.find((asset) => asset.symbol === selectedSymbol) ?? snapshot.assets[0];
  const apiPath = selectedAsset ? `/api/score/${selectedAsset.symbol}` : "/api/scores";
  const pageCopy = PAGE_COPY[initialView];
  const macroContext = snapshot.macroContext;

  const refresh = useCallback(async (force = false) => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`/api/scores${force ? "?refresh=1" : ""}`, {
        cache: "no-store"
      });

      if (!response.ok) {
        throw new Error(`Score endpoint returned ${response.status}`);
      }

      const nextSnapshot = (await response.json()) as DashboardSnapshot;
      setSnapshot(nextSnapshot);
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : "Unable to refresh scores");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => {
      void refresh(false);
    }, snapshot.pollIntervalMs);

    return () => window.clearInterval(interval);
  }, [refresh, snapshot.pollIntervalMs]);

  useEffect(
    () => () => {
      if (copyResetTimer.current !== undefined) {
        window.clearTimeout(copyResetTimer.current);
      }
    },
    []
  );

  const safest = useMemo(
    () => [...snapshot.assets].sort((a, b) => b.score - a.score)[0],
    [snapshot.assets]
  );
  const thinnest = useMemo(
    () => [...snapshot.assets].sort((a, b) => a.score - b.score)[0],
    [snapshot.assets]
  );

  async function copyApiPath() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${apiPath}`);
      setCopied(true);

      if (copyResetTimer.current !== undefined) {
        window.clearTimeout(copyResetTimer.current);
      }

      copyResetTimer.current = window.setTimeout(() => setCopied(false), 1_500);
    } catch {
      setCopied(false);
    }
  }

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
          <div className="top-actions">
            <div className="source-strip">
              <span>
                <RadioTower aria-hidden size={14} />
                SoDEX {snapshot.environment}
              </span>
              <span>
                <Database aria-hidden size={14} />
                SoSoValue {snapshot.sosoEnabled ? selectedAsset.source.soso : "env needed"}
              </span>
              <span>
                <Server aria-hidden size={14} />
                SSI {selectedAsset.source.ssi}
              </span>
            </div>
            <button
              className="icon-button"
              disabled={loading}
              onClick={() => void refresh(false)}
              type="button"
            >
              <RefreshCw aria-hidden className={loading ? "spin" : ""} size={16} />
              Sync
            </button>
          </div>
        </nav>

        <div className="hero-grid">
          <div className="hero-copy">
            <span className="eyebrow">{pageCopy.eyebrow}</span>
            <h1>{pageCopy.title}</h1>
            <p>{pageCopy.description}</p>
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
          label="Cache"
          value={`${snapshot.storage.latestSnapshot} ${formatDuration(snapshot.storage.cacheAgeMs)}`}
        />
        <Metric
          icon={<Bell aria-hidden size={18} />}
          label="Alert log"
          value={String(snapshot.alerts.length)}
        />
        <Metric
          icon={<CalendarClock aria-hidden size={18} />}
          label="Macro watch"
          value={formatMacroMetric(macroContext)}
        />
      </section>

      <section className="control-band" aria-label="Asset controls">
        <div className="segmented-control" aria-label="Dashboard view">
          {VIEWS.map((view) => (
            <a
              aria-current={initialView === view.id ? "page" : undefined}
              className={initialView === view.id ? "active" : ""}
              href={view.href}
              key={view.id}
            >
              {view.icon}
              {view.label}
            </a>
          ))}
        </div>
        <div className="api-actions">
          <button className="text-button" onClick={() => void copyApiPath()} type="button">
            <Clipboard aria-hidden size={16} />
            {copied ? "Copied" : "Copy API"}
          </button>
          <a className="text-button" href={apiPath} rel="noreferrer" target="_blank">
            <ExternalLink aria-hidden size={16} />
            Open API
          </a>
        </div>
      </section>

      {error ? <p className="global-error">{error}</p> : null}
      {snapshot.errors?.length ? (
        <div className="global-error" role="status">
          {snapshot.errors.slice(0, 3).map((snapshotError) => (
            <p key={snapshotError}>{snapshotError}</p>
          ))}
        </div>
      ) : null}

      <section className="workspace-grid">
        <div className="asset-panel score-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">{selectedAsset.sodexSymbol}</span>
              <h2>{selectedAsset.name} liquidity</h2>
            </div>
            <StatusPill status={selectedAsset.status} />
          </div>

          <div className="main-score">
            <span>{selectedAsset.score}</span>
            <div className="score-meta">
              <div
                aria-label={`${selectedAsset.score} score`}
                aria-valuemax={100}
                aria-valuemin={0}
                aria-valuenow={selectedAsset.score}
                className="health-meter"
                role="progressbar"
              >
                <i style={{ width: `${selectedAsset.score}%` }} />
              </div>
              <p>
                Previous {selectedAsset.previousScore} · updated {formatTime(snapshot.asOf)} ·
                model {snapshot.model.version}
              </p>
            </div>
          </div>

          <SignalGrid asset={selectedAsset} />
        </div>

        {initialView === "overview" ? (
          <OverviewView asset={selectedAsset} snapshot={snapshot} />
        ) : null}

        {initialView === "execution" ? (
          <ExecutionView asset={selectedAsset} snapshot={snapshot} />
        ) : null}

        {initialView === "context" ? (
          <ContextView asset={selectedAsset} snapshot={snapshot} />
        ) : null}
      </section>
    </main>
  );
}

function OverviewView({
  asset,
  snapshot
}: {
  asset: AssetScore;
  snapshot: DashboardSnapshot;
}) {
  return (
    <>
      <div className="asset-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">SoDEX orderbook</span>
            <h2>Depth profile</h2>
          </div>
          <span className="block-tag">Block {asset.blockHeight ?? "--"}</span>
        </div>
        <DepthChart asset={asset} />
      </div>

      <div className="asset-panel wide-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">Durable history</span>
            <h2>Score pressure line</h2>
          </div>
          <span className="block-tag">{asset.history.length} points</span>
        </div>
        <HistoryLine points={asset.history} />
        <p className="panel-note">
          Stored in {snapshot.storage.history}; no synthetic points are drawn.
        </p>
      </div>
    </>
  );
}

function ExecutionView({
  asset,
  snapshot
}: {
  asset: AssetScore;
  snapshot: DashboardSnapshot;
}) {
  return (
    <>
      <div className="asset-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">Fill quality</span>
            <h2>{formatUsd(asset.execution.notionalUsd)} execution test</h2>
          </div>
          <RiskPill risk={asset.execution.risk} />
        </div>

        <div className="execution-grid">
          <ExecutionMetric label="Buy slippage" value={`${asset.execution.buySlippageBps} bps`} />
          <ExecutionMetric label="Sell slippage" value={`${asset.execution.sellSlippageBps} bps`} />
          <ExecutionMetric label="Buy fill" value={`${asset.execution.buyFillPct}%`} />
          <ExecutionMetric label="Sell fill" value={`${asset.execution.sellFillPct}%`} />
        </div>
        <p className="panel-note">{asset.execution.detail}</p>
      </div>

      <div className="asset-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">Published model</span>
            <h2>Thresholds and weights</h2>
          </div>
          <span className="block-tag">{snapshot.model.version}</span>
        </div>

        <div className="threshold-list">
          {snapshot.model.thresholds.map((threshold) => (
            <div key={threshold.status}>
              <StatusPill status={threshold.status} />
              <strong>
                {threshold.minScore}-{threshold.maxScore}
              </strong>
              <span>{threshold.meaning}</span>
            </div>
          ))}
        </div>
        <div className="model-facts">
          <span>Depth band {snapshot.model.depthBandBps} bps</span>
          <span>Spread danger {snapshot.model.spreadDangerBps} bps</span>
          <span>Warn {snapshot.model.slippageWarnBps} bps</span>
          <span>Alert {snapshot.model.slippageAlertBps} bps</span>
        </div>
      </div>
    </>
  );
}

function ContextView({
  asset,
  snapshot
}: {
  asset: AssetScore;
  snapshot: DashboardSnapshot;
}) {
  const macro = snapshot.macroContext;

  return (
    <>
      <div className="asset-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">SoSoValue Indexes</span>
            <h2>SSI basket context</h2>
          </div>
          <span className={`source-dot ${asset.source.ssi}`} />
        </div>
        {asset.indexContext ? (
          <div className="index-context">
            <strong>{asset.indexContext.label}</strong>
            <div>
              <span>Price {asset.indexContext.price.toFixed(3)}</span>
              <span>24h {formatPercent(asset.indexContext.changePct24h)}</span>
              <span>7d {formatPercent(asset.indexContext.roi7d)}</span>
              {asset.indexContext.constituentWeight !== undefined ? (
                <span>Weight {formatPercent(asset.indexContext.constituentWeight)}</span>
              ) : null}
            </div>
            <p>{asset.indexContext.detail}</p>
          </div>
        ) : (
          <div className="quiet-state">SSI context is neutral until index data matches.</div>
        )}
      </div>

      <div className="asset-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">SoSoValue feed</span>
            <h2>Recent context</h2>
          </div>
          <span className={`source-dot ${asset.source.soso}`} />
        </div>
        <div className="news-list">
          {asset.news.length ? (
            asset.news.slice(0, 4).map((item) => (
              item.url ? (
                <a
                  href={item.url}
                  key={`${item.title}-${item.releasedAt}`}
                  rel="noreferrer"
                  target="_blank"
                >
                  {item.title}
                </a>
              ) : (
                <span className="news-item" key={`${item.title}-${item.releasedAt}`}>
                  {item.title}
                </span>
              )
            ))
          ) : (
            <div className="quiet-state">Set SOSOVALUE_API_KEY for live news context.</div>
          )}
        </div>
      </div>

      <div className="asset-panel macro-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">SoSoValue macro</span>
            <h2>Event calendar</h2>
          </div>
          <span className={`source-dot ${macro?.source ?? "neutral"}`} />
        </div>
        {macro?.nextEvents.length ? (
          <div className="macro-calendar">
            {macro.nextEvents.slice(0, 4).map((day) => (
              <div className="macro-day" key={day.date}>
                <strong>{formatDateShort(day.date)}</strong>
                <div>
                  {day.events.slice(0, 3).map((event) => (
                    <span key={`${day.date}-${event}`}>{event}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="quiet-state">
            {macro?.detail ?? "Set SOSOVALUE_API_KEY for live macro context."}
          </div>
        )}

        {macro?.history.length ? (
          <div className="macro-history">
            {macro.history.slice(0, 4).map((point) => (
              <div key={`${point.event}-${point.date}`}>
                <span>{point.event}</span>
                <strong>{formatMacroSurprise(point.surprise)}</strong>
                <small>
                  {formatDateShort(point.date)} · actual {formatMacroValue(point.actual)} ·
                  forecast {formatMacroValue(point.forecast)}
                </small>
              </div>
            ))}
          </div>
        ) : null}
        {macro?.nextEvents.length || macro?.history.length ? (
          <p className="panel-note">{macro.detail}</p>
        ) : null}
      </div>

      <div className="asset-panel wide-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">Alert history</span>
            <h2>Recent warnings</h2>
          </div>
          <span className="block-tag">{snapshot.storage.alerts}</span>
        </div>
        <div className="alert-list">
          {snapshot.alerts.length ? (
            snapshot.alerts.map((alert) => (
              <div className={`alert-row ${alert.severity.toLowerCase()}`} key={alert.id}>
                <strong>{alert.asset}</strong>
                <span>{alert.message}</span>
                <small>{formatTime(alert.createdAt)}</small>
              </div>
            ))
          ) : (
            <div className="quiet-state">No liquidity alerts have been recorded yet.</div>
          )}
        </div>
      </div>
    </>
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
      aria-pressed={isSelected}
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

function ExecutionMetric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function RiskPill({ risk }: { risk: AssetScore["execution"]["risk"] }) {
  return <span className={`risk-pill risk-${risk.toLowerCase()}`}>{risk}</span>;
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("en", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).format(new Date(value));
}

function formatDuration(ms: number) {
  if (ms < 1_000) {
    return "now";
  }

  return `${Math.round(ms / 1_000)}s`;
}

function formatMacroMetric(macro: MacroContext | undefined) {
  const next = macro?.nextEvents[0];

  if (!macro) {
    return "neutral";
  }

  if (!next) {
    return macro.source;
  }

  return `${formatDateShort(next.date)} ${next.events[0] ?? macro.source}`;
}

function formatDateShort(value: string) {
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric"
  }).format(new Date(`${value}T00:00:00Z`));
}

function formatMacroValue(value: number | undefined) {
  return value === undefined
    ? "n/a"
    : value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function formatMacroSurprise(value: number | undefined) {
  if (value === undefined) {
    return "No forecast";
  }

  return `${value > 0 ? "+" : ""}${formatMacroValue(value)}`;
}

function formatUsd(value: number) {
  if (value >= 1_000_000) {
    return `$${(value / 1_000_000).toFixed(1)}M`;
  }

  if (value >= 1_000) {
    return `$${(value / 1_000).toFixed(0)}K`;
  }

  return `$${value.toFixed(0)}`;
}

function formatPercent(value: number) {
  return `${(value * 100).toFixed(2)}%`;
}
