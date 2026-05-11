import { loadEnvConfig } from "@next/env";

async function main() {
  loadEnvConfig(process.cwd());

  const { getDashboardSnapshot } = await import("../src/lib/score");
  const snapshot = await getDashboardSnapshot();

  console.log(
    JSON.stringify(
      {
        asOf: snapshot.asOf,
        environment: snapshot.environment,
        assets: snapshot.assets.map((asset) => ({
          symbol: asset.symbol,
          score: asset.score,
          status: asset.status,
          spreadBps: Math.round(asset.spreadBps),
          bidDepthUsd: Math.round(asset.bidDepthUsd),
          askDepthUsd: Math.round(asset.askDepthUsd),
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
