import { loadEnvConfig } from "@next/env";

async function main() {
  loadEnvConfig(process.cwd());

  const { getDashboardSnapshot } = await import("../src/lib/score");
  const snapshot = await getDashboardSnapshot(undefined, {
    forceRefresh: true,
    refreshSource: "cli"
  });

  console.log(
    JSON.stringify(
      {
        asOf: snapshot.asOf,
        environment: snapshot.environment,
        storage: snapshot.storage,
        model: snapshot.model,
        assets: snapshot.assets.map((asset) => ({
          symbol: asset.symbol,
          score: asset.score,
          status: asset.status,
          spreadBps: Math.round(asset.spreadBps),
          bidDepthUsd: Math.round(asset.bidDepthUsd),
          askDepthUsd: Math.round(asset.askDepthUsd),
          execution: asset.execution,
          indexContext: asset.indexContext,
          blockHeight: asset.blockHeight,
          sources: asset.source
        }))
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
