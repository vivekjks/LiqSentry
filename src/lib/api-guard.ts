import { timingSafeEqual } from "node:crypto";

import {
  FORCE_REFRESH_COOLDOWN_MS,
  FORCE_REFRESH_MAX_PER_MINUTE,
  LIQSENTRY_REFRESH_SECRET
} from "@/lib/config";

type RefreshLimitState = {
  count: number;
  lastAt: number;
  windowStartedAt: number;
};

type RefreshGuardResult =
  | { allowed: true }
  | {
      allowed: false;
      body: {
        error: string;
        message: string;
        retryAfterSeconds?: number;
      };
      headers?: HeadersInit;
      status: 401 | 429;
    };

const REFRESH_WINDOW_MS = 60_000;
const refreshLimits = new Map<string, RefreshLimitState>();

export function checkForcedRefresh(request: Request): RefreshGuardResult {
  if (!hasValidRefreshSecret(request)) {
    return {
      allowed: false,
      body: {
        error: "Unauthorized refresh",
        message: "Forced refresh requires a valid refresh token."
      },
      status: 401
    };
  }

  const now = Date.now();
  const clientKey = getClientKey(request);
  pruneRefreshLimits(now);

  const existing = refreshLimits.get(clientKey);
  const state =
    existing && now - existing.windowStartedAt < REFRESH_WINDOW_MS
      ? existing
      : { count: 0, lastAt: 0, windowStartedAt: now };

  const cooldownRemaining = FORCE_REFRESH_COOLDOWN_MS - (now - state.lastAt);

  if (cooldownRemaining > 0) {
    return refreshLimited(
      "Forced refresh was requested too recently.",
      Math.ceil(cooldownRemaining / 1_000)
    );
  }

  if (state.count >= FORCE_REFRESH_MAX_PER_MINUTE) {
    const retryAfterSeconds = Math.ceil(
      (REFRESH_WINDOW_MS - (now - state.windowStartedAt)) / 1_000
    );

    return refreshLimited(
      "Forced refresh rate limit reached for this client.",
      retryAfterSeconds
    );
  }

  refreshLimits.set(clientKey, {
    count: state.count + 1,
    lastAt: now,
    windowStartedAt: state.windowStartedAt
  });

  return { allowed: true };
}

function refreshLimited(message: string, retryAfterSeconds: number): RefreshGuardResult {
  return {
    allowed: false,
    body: {
      error: "Forced refresh rate limited",
      message,
      retryAfterSeconds
    },
    headers: {
      "Retry-After": String(retryAfterSeconds)
    },
    status: 429
  };
}

function hasValidRefreshSecret(request: Request) {
  if (!LIQSENTRY_REFRESH_SECRET) {
    return true;
  }

  const token =
    request.headers.get("x-liqsentry-refresh-token") ??
    parseBearerToken(request.headers.get("authorization"));

  return token ? safeEqual(token, LIQSENTRY_REFRESH_SECRET) : false;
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

function getClientKey(request: Request) {
  const forwardedFor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwardedFor || request.headers.get("x-real-ip") || "local";
}

function pruneRefreshLimits(now: number) {
  if (refreshLimits.size < 1_000) {
    return;
  }

  for (const [key, state] of refreshLimits) {
    if (now - state.windowStartedAt > REFRESH_WINDOW_MS * 2) {
      refreshLimits.delete(key);
    }
  }
}
