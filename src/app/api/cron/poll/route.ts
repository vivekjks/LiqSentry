import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { CRON_SECRET, LIQSENTRY_REFRESH_SECRET } from "@/lib/config";
import { refreshDashboardSnapshot } from "@/lib/score";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!hasValidCronSecret(request)) {
    return NextResponse.json(
      {
        error: "Unauthorized cron request",
        message: "Cron polling requires a valid bearer token."
      },
      { status: 401 }
    );
  }

  const snapshot = await refreshDashboardSnapshot({
    forceRefresh: true,
    refreshSource: "worker",
    notifyAlerts: true
  });

  return NextResponse.json({
    ok: true,
    asOf: snapshot.asOf,
    refreshSource: snapshot.refreshSource,
    storage: snapshot.storage,
    alerts: snapshot.alerts.length,
    assets: snapshot.assets.map((asset) => ({
      symbol: asset.symbol,
      score: asset.score,
      status: asset.status,
      sources: asset.source
    }))
  });
}

function hasValidCronSecret(request: Request) {
  const expectedSecret = CRON_SECRET ?? LIQSENTRY_REFRESH_SECRET;

  if (!expectedSecret) {
    return process.env.NODE_ENV !== "production";
  }

  const token = parseBearerToken(request.headers.get("authorization"));
  return token ? safeEqual(token, expectedSecret) : false;
}

function parseBearerToken(value: string | null) {
  const match = value?.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim();
}

function safeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return timingSafeEqual(leftBuffer, rightBuffer);
}
