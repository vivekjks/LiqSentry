import { loadEnvConfig } from "@next/env";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  loadEnvConfig(process.cwd());

  const { POLL_INTERVAL_MS } = await import("../src/lib/config");
  const { refreshDashboardSnapshot } = await import("../src/lib/score");
  const once = process.argv.includes("--once");

  do {
    const startedAt = Date.now();
    const snapshot = await refreshDashboardSnapshot({
      forceRefresh: true,
      refreshSource: "worker",
      notifyAlerts: true
    });

    console.log(
      JSON.stringify({
        asOf: snapshot.asOf,
        refreshSource: snapshot.refreshSource,
        assets: snapshot.assets.map((asset) => ({
          symbol: asset.symbol,
          score: asset.score,
          status: asset.status
        })),
        alerts: snapshot.alerts.length,
        storage: snapshot.storage
      })
    );

    if (once) {
      break;
    }

    await sleep(Math.max(1_000, POLL_INTERVAL_MS - (Date.now() - startedAt)));
  } while (true);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
