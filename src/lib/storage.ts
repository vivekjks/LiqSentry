import Redis from "ioredis";
import { Pool } from "pg";

import {
  ALERT_HISTORY_LIMIT,
  DATABASE_SSL,
  DATABASE_URL,
  REDIS_URL,
  SCORE_CACHE_TTL_MS,
  SCORE_HISTORY_LIMIT,
  STORAGE_RETRY_MS
} from "@/lib/config";
import {
  appendAlerts,
  appendScore,
  getAlertHistory as getMemoryAlertHistory,
  getPreviousScore as getMemoryPreviousScore,
  getScoreHistory as getMemoryScoreHistory
} from "@/lib/history";
import type {
  AlertItem,
  AssetScore,
  DashboardSnapshot,
  ScorePoint,
  StorageHealth,
  StorageState
} from "@/lib/types";

const SNAPSHOT_KEY = "liqsentry:snapshot:latest";

type GlobalState = typeof globalThis & {
  __liqsentryRedis?: Redis;
  __liqsentryPg?: Pool;
  __liqsentrySchemaReady?: Promise<void>;
  __liqsentrySnapshot?: DashboardSnapshot;
  __liqsentrySnapshotExpiresAt?: number;
  __liqsentryRedisFailed?: boolean;
  __liqsentryRedisFailedAt?: number;
  __liqsentryRedisLastError?: string;
  __liqsentryPgFailed?: boolean;
  __liqsentryPgFailedAt?: number;
  __liqsentryPgLastError?: string;
};

const globalState = globalThis as GlobalState;

export async function readCachedSnapshot(options: { allowExpired?: boolean } = {}) {
  const redisSnapshot = await withRedis(async (redis) => {
    const raw = await redis.get(SNAPSHOT_KEY);
    return raw ? (JSON.parse(raw) as DashboardSnapshot) : undefined;
  });

  if (redisSnapshot) {
    return markCacheHit(redisSnapshot);
  }

  const postgresSnapshot = await readPostgresSnapshot(options.allowExpired);

  if (postgresSnapshot) {
    return markCacheHit(postgresSnapshot);
  }

  if (
    globalState.__liqsentrySnapshot &&
    (options.allowExpired || (globalState.__liqsentrySnapshotExpiresAt ?? 0) > Date.now())
  ) {
    return markCacheHit(globalState.__liqsentrySnapshot);
  }

  return undefined;
}

export async function cacheSnapshot(snapshot: DashboardSnapshot) {
  const expiresAt = Date.now() + SCORE_CACHE_TTL_MS;
  globalState.__liqsentrySnapshot = snapshot;
  globalState.__liqsentrySnapshotExpiresAt = expiresAt;

  await withRedis((redis) =>
    redis.set(SNAPSHOT_KEY, JSON.stringify(snapshot), "PX", SCORE_CACHE_TTL_MS)
  );

  await withPg(async (pool) => {
    await ensureSchema(pool);
    await pool.query(
      `insert into liqsentry_latest_snapshot (id, payload, created_at)
       values ($1, $2::jsonb, $3)
       on conflict (id) do update
       set payload = excluded.payload,
           created_at = excluded.created_at`,
      [SNAPSHOT_KEY, JSON.stringify(snapshot), snapshot.asOf]
    );
  });
}

export async function persistSnapshot(snapshot: DashboardSnapshot) {
  const persistedAt = new Date(snapshot.asOf);

  for (const asset of snapshot.assets) {
    appendScore(asset.symbol, asset.score, persistedAt);
  }

  appendAlerts(snapshot.alerts);

  await withPg(async (pool) => {
    await ensureSchema(pool);

    for (const asset of snapshot.assets) {
      await pool.query(
        `insert into liqsentry_score_history
          (symbol, score, status, spread_bps, bid_depth_usd, ask_depth_usd, payload, created_at)
         values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
        [
          asset.symbol,
          asset.score,
          asset.status,
          asset.spreadBps,
          asset.bidDepthUsd,
          asset.askDepthUsd,
          JSON.stringify(asset),
          snapshot.asOf
        ]
      );
    }

    for (const alert of snapshot.alerts) {
      await pool.query(
        `insert into liqsentry_alert_history
          (id, asset, severity, score, message, created_at)
         values ($1, $2, $3, $4, $5, $6)
         on conflict (id) do nothing`,
        [alert.id, alert.asset, alert.severity, alert.score, alert.message, alert.createdAt]
      );
    }
  });
}

export async function getPreviousScore(symbol: string, fallback: number) {
  const score = await withPg(async (pool) => {
    await ensureSchema(pool);
    const result = await pool.query<{ score: number }>(
      `select score
       from liqsentry_score_history
       where symbol = $1
       order by created_at desc
       limit 1`,
      [symbol]
    );

    return result.rows[0]?.score;
  });

  return score ?? getMemoryPreviousScore(symbol, fallback);
}

export async function getScoreHistory(symbol: string, limit = SCORE_HISTORY_LIMIT) {
  const rows = await withPg(async (pool) => {
    await ensureSchema(pool);
    const result = await pool.query<ScorePoint>(
      `select created_at as at, score
       from liqsentry_score_history
       where symbol = $1
       order by created_at desc
       limit $2`,
      [symbol, limit]
    );

    return result.rows
      .reverse()
      .map((row) => ({ at: new Date(row.at).toISOString(), score: row.score }));
  });

  return rows ?? getMemoryScoreHistory(symbol).slice(-limit);
}

export async function getRecentAssetSnapshot(symbol: string, maxAgeMs: number) {
  const cutoff = new Date(Date.now() - maxAgeMs).toISOString();
  const row = await withPg(async (pool) => {
    await ensureSchema(pool);
    const result = await pool.query<{ payload: AssetScore | string }>(
      `select payload
       from liqsentry_score_history
       where symbol = $1
         and created_at >= $2
         and (
           payload->'source'->>'soso' <> 'error'
           or payload->'source'->>'ssi' <> 'error'
         )
       order by created_at desc
       limit 1`,
      [symbol, cutoff]
    );

    return result.rows[0];
  });

  if (!row?.payload) {
    return undefined;
  }

  return typeof row.payload === "string"
    ? (JSON.parse(row.payload) as AssetScore)
    : row.payload;
}

export async function getAlertHistory(limit = ALERT_HISTORY_LIMIT) {
  const rows = await withPg(async (pool) => {
    await ensureSchema(pool);
    const result = await pool.query<AlertItem>(
      `select id, asset, severity, score, message, created_at as "createdAt"
       from liqsentry_alert_history
       order by created_at desc
       limit $1`,
      [limit]
    );

    return result.rows.map((row) => ({
      ...row,
      createdAt: new Date(row.createdAt).toISOString()
    }));
  });

  return rows ?? getMemoryAlertHistory(limit);
}

export function getStorageState(
  latestSnapshot: StorageState["latestSnapshot"],
  asOf?: string
): StorageState {
  return {
    cache:
      REDIS_URL && !globalState.__liqsentryRedisFailed
        ? "redis"
        : DATABASE_URL && !globalState.__liqsentryPgFailed
          ? "postgres"
          : "memory",
    history: DATABASE_URL && !globalState.__liqsentryPgFailed ? "postgres" : "memory",
    alerts: DATABASE_URL && !globalState.__liqsentryPgFailed ? "postgres" : "memory",
    latestSnapshot,
    cacheAgeMs: asOf ? Math.max(0, Date.now() - Date.parse(asOf)) : 0,
    lastPersistedAt: asOf
  };
}

export async function getStorageHealth(): Promise<StorageHealth> {
  const redis = await withRedis(async (client) => {
    const pong = await client.ping();
    return pong === "PONG" ? ("ok" as const) : ("error" as const);
  });
  const postgres = await withPg(async (pool) => {
    await ensureSchema(pool);
    await pool.query("select 1");
    return "ok" as const;
  });

  return {
    redis: REDIS_URL ? redis ?? "error" : "disabled",
    postgres: DATABASE_URL ? postgres ?? "error" : "disabled"
  };
}

function markCacheHit(snapshot: DashboardSnapshot): DashboardSnapshot {
  return {
    ...snapshot,
    storage: getStorageState("hit", snapshot.asOf)
  };
}

async function readPostgresSnapshot(allowExpired = false) {
  return withPg(async (pool) => {
    await ensureSchema(pool);
    const result = await pool.query<{
      payload: DashboardSnapshot;
      created_at: Date | string;
    }>(
      `select payload, created_at
       from liqsentry_latest_snapshot
       where id = $1
       limit 1`,
      [SNAPSHOT_KEY]
    );
    const row = result.rows[0];

    if (!row) {
      return undefined;
    }

    const createdAt = new Date(row.created_at).getTime();

    if (!allowExpired && Date.now() - createdAt > SCORE_CACHE_TTL_MS) {
      return undefined;
    }

    return row.payload;
  });
}

function getRedis() {
  if (!REDIS_URL) {
    return undefined;
  }

  if (globalState.__liqsentryRedisFailed) {
    if (!shouldRetry(globalState.__liqsentryRedisFailedAt)) {
      return undefined;
    }

    globalState.__liqsentryRedisFailed = false;
    globalState.__liqsentryRedisLastError = undefined;
  }

  if (!globalState.__liqsentryRedis) {
    globalState.__liqsentryRedis = new Redis(REDIS_URL, {
      enableOfflineQueue: false,
      lazyConnect: true,
      maxRetriesPerRequest: 1
    });
    globalState.__liqsentryRedis.on("error", (error) => markRedisFailed(error));
  }

  return globalState.__liqsentryRedis;
}

async function withRedis<T>(operation: (redis: Redis) => Promise<T>) {
  const redis = getRedis();

  if (!redis) {
    return undefined;
  }

  try {
    if (redis.status === "wait") {
      await redis.connect();
    }

    return await operation(redis);
  } catch (error) {
    markRedisFailed(error);
    return undefined;
  }
}

function getPg() {
  if (!DATABASE_URL) {
    return undefined;
  }

  if (globalState.__liqsentryPgFailed) {
    if (!shouldRetry(globalState.__liqsentryPgFailedAt)) {
      return undefined;
    }

    globalState.__liqsentryPgFailed = false;
    globalState.__liqsentryPgLastError = undefined;
  }

  if (!globalState.__liqsentryPg) {
    globalState.__liqsentryPg = new Pool({
      connectionString: getPgConnectionString(),
      max: 4,
      ssl: DATABASE_SSL ? { rejectUnauthorized: false } : undefined
    });
    globalState.__liqsentryPg.on("error", (error) => markPgFailed(error));
  }

  return globalState.__liqsentryPg;
}

function getPgConnectionString() {
  if (!DATABASE_SSL || !DATABASE_URL) {
    return DATABASE_URL;
  }

  try {
    const url = new URL(DATABASE_URL);
    url.searchParams.delete("sslmode");
    return url.toString();
  } catch {
    return DATABASE_URL.replace(/([?&])sslmode=[^&]*&?/, "$1").replace(/[?&]$/, "");
  }
}

async function withPg<T>(operation: (pool: Pool) => Promise<T>) {
  const pool = getPg();

  if (!pool) {
    return undefined;
  }

  try {
    return await operation(pool);
  } catch (error) {
    markPgFailed(error);
    return undefined;
  }
}

function shouldRetry(failedAt: number | undefined) {
  return Date.now() - (failedAt ?? 0) >= STORAGE_RETRY_MS;
}

function markRedisFailed(error: unknown) {
  const message = formatStorageError(error);

  globalState.__liqsentryRedisFailed = true;
  globalState.__liqsentryRedisFailedAt = Date.now();
  globalState.__liqsentryRedisLastError = message;

  if (globalState.__liqsentryRedis) {
    globalState.__liqsentryRedis.disconnect();
    globalState.__liqsentryRedis = undefined;
  }

  console.warn(`[LiqSentry] Redis unavailable; using memory cache fallback: ${message}`);
}

function markPgFailed(error: unknown) {
  const message = formatStorageError(error);
  const pool = globalState.__liqsentryPg;

  globalState.__liqsentryPgFailed = true;
  globalState.__liqsentryPgFailedAt = Date.now();
  globalState.__liqsentryPgLastError = message;
  globalState.__liqsentryPg = undefined;
  globalState.__liqsentrySchemaReady = undefined;

  if (pool) {
    void pool.end().catch(() => undefined);
  }

  console.warn(`[LiqSentry] PostgreSQL unavailable; using memory history fallback: ${message}`);
}

function formatStorageError(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function ensureSchema(pool: Pool) {
  globalState.__liqsentrySchemaReady ??= pool.query(`
    create table if not exists liqsentry_score_history (
      id bigserial primary key,
      symbol text not null,
      score integer not null,
      status text not null,
      spread_bps double precision not null,
      bid_depth_usd double precision not null,
      ask_depth_usd double precision not null,
      payload jsonb not null,
      created_at timestamptz not null
    );

    create index if not exists liqsentry_score_history_symbol_created_idx
      on liqsentry_score_history (symbol, created_at desc);

    create table if not exists liqsentry_latest_snapshot (
      id text primary key,
      payload jsonb not null,
      created_at timestamptz not null
    );

    create table if not exists liqsentry_alert_history (
      id text primary key,
      asset text not null,
      severity text not null,
      score integer not null,
      message text not null,
      created_at timestamptz not null
    );

    create index if not exists liqsentry_alert_history_created_idx
      on liqsentry_alert_history (created_at desc);

    alter table liqsentry_score_history enable row level security;
    alter table liqsentry_latest_snapshot enable row level security;
    alter table liqsentry_alert_history enable row level security;
  `).then(() => undefined);

  await globalState.__liqsentrySchemaReady;
}
