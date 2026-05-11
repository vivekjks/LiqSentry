import { NextResponse } from "next/server";

import { SODEX_ENV, SODEX_SPOT_REST_URL, hasSosoApiKey } from "@/lib/config";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({
    ok: true,
    name: "LiqSentry",
    sodexEnvironment: SODEX_ENV,
    sodexEndpoint: SODEX_SPOT_REST_URL,
    sosoConfigured: hasSosoApiKey(),
    checkedAt: new Date().toISOString()
  });
}
