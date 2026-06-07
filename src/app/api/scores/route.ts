import { NextResponse } from "next/server";

import { checkForcedRefresh } from "@/lib/api-guard";
import { getUnsupportedAssetSymbols, WATCHED_ASSET_SYMBOLS } from "@/lib/assets";
import { getDashboardSnapshot } from "@/lib/score";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const assets = searchParams
    .get("assets")
    ?.split(",")
    .map((asset) => asset.trim())
    .filter(Boolean);
  const forceRefresh = searchParams.get("refresh") === "1";
  const unsupportedAssets = assets ? getUnsupportedAssetSymbols(assets) : [];

  if (unsupportedAssets.length) {
    return NextResponse.json(
      {
        error: "Unsupported assets",
        message: `Unsupported assets requested: ${unsupportedAssets.join(", ")}`,
        supportedAssets: WATCHED_ASSET_SYMBOLS
      },
      { status: 400 }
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
    const snapshot = await getDashboardSnapshot(assets, {
      forceRefresh,
      refreshSource: "api"
    });
    return NextResponse.json(snapshot);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown score error";

    return NextResponse.json(
      {
        error: "Unable to calculate liquidity scores",
        message
      },
      { status: 502 }
    );
  }
}
