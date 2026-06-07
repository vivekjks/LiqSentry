import { NextResponse } from "next/server";

import { getAlertHistory } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const requestedLimit = Number(searchParams.get("limit") ?? 50);
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(200, Math.max(1, Math.round(requestedLimit)))
    : 50;

  return NextResponse.json({
    alerts: await getAlertHistory(limit),
    asOf: new Date().toISOString()
  });
}
