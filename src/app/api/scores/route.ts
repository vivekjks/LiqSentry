import { NextResponse } from "next/server";

import { getDashboardSnapshot } from "@/lib/score";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const assets = searchParams
    .get("assets")
    ?.split(",")
    .map((asset) => asset.trim())
    .filter(Boolean);

  try {
    const snapshot = await getDashboardSnapshot(assets);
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
