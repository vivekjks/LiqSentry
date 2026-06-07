import { NextResponse } from "next/server";

import { SODEX_ENV, SODEX_SPOT_REST_URL, hasSosoApiKey } from "@/lib/config";
import { getStorageHealth } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  const storage = await getStorageHealth();
  const ok = storage.redis !== "error" && storage.postgres !== "error";

  return NextResponse.json(
    {
      ok,
      name: "LiqSentry",
      sodexEnvironment: SODEX_ENV,
      sodexEndpoint: SODEX_SPOT_REST_URL,
      sosoConfigured: hasSosoApiKey(),
      storage,
      checkedAt: new Date().toISOString()
    },
    { status: ok ? 200 : 503 }
  );
}
