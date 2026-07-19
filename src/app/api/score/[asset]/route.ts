import { NextResponse } from "next/server";

import { checkForcedRefresh } from "@/lib/api-guard";
import { getUnsupportedAssetSymbols, WATCHED_ASSET_SYMBOLS } from "@/lib/assets";
import { getDashboardSnapshot } from "@/lib/score";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    asset: string;
  }>;
};

export async function GET(request: Request, context: RouteContext) {
  const { searchParams } = new URL(request.url);
  const { asset } = await context.params;
  const forceRefresh = searchParams.get("refresh") === "1";
  const unsupportedAssets = getUnsupportedAssetSymbols([asset]);

  if (unsupportedAssets.length) {
    return NextResponse.json(
      {
        error: "Asset is not watched",
        supportedAssets: WATCHED_ASSET_SYMBOLS
      },
      { status: 404 }
    );
  }

  if (forceRefresh) {
    const guard = checkForcedRefresh(request);

    if (!guard.allowed) {
      return NextResponse.json(guard.body, {
        headers: guard.headers,
        status: guard.status
      });
    }
  }

  try {
    const snapshot = await getDashboardSnapshot([asset], {
      forceRefresh,
      refreshSource: "api"
    });
    const score = snapshot.assets[0];

    if (!score || score.symbol.toLowerCase() !== asset.toLowerCase()) {
      return NextResponse.json({ error: "Asset is not watched" }, { status: 404 });
    }

    return NextResponse.json({
      asOf: snapshot.asOf,
      environment: snapshot.environment,
      model: snapshot.model,
      storage: snapshot.storage,
      macroContext: snapshot.macroContext,
      asset: score
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown score error";

    return NextResponse.json(
      {
        error: "Unable to calculate liquidity score",
        message
      },
      { status: 502 }
    );
  }
}
