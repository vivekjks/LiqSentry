import { REQUEST_TIMEOUT_MS } from "@/lib/config";

export class UpstreamError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly upstream?: string,
    public readonly retryAfterSeconds?: number
  ) {
    super(message);
    this.name = "UpstreamError";
  }
}

export async function fetchJson<T>(
  url: string,
  options: RequestInit & { timeoutMs?: number; upstream?: string } = {}
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? REQUEST_TIMEOUT_MS
  );

  try {
    const response = await fetch(url, {
      ...options,
      cache: "no-store",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(options.headers ?? {})
      }
    });

    if (!response.ok) {
      const upstream = options.upstream ?? "upstream";
      const upstreamError = await readErrorMessage(response);
      const retryAfterSeconds = firstFiniteSeconds(
        response.headers.get("retry-after"),
        response.headers.get("x-ratelimit-reset")
          ? Math.ceil((Number(response.headers.get("x-ratelimit-reset")) - Date.now()) / 1000)
          : undefined,
        upstreamError.retryAfterSeconds
      );

      throw new UpstreamError(
        `${upstream} returned HTTP ${response.status}${
          upstreamError.message ? `: ${upstreamError.message}` : ""
        }`,
        response.status,
        options.upstream,
        retryAfterSeconds
      );
    }

    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof UpstreamError) {
      throw error;
    }

    const message = error instanceof Error ? error.message : "Unknown fetch error";
    throw new UpstreamError(message, undefined, options.upstream);
  } finally {
    clearTimeout(timeout);
  }
}

async function readErrorMessage(response: Response) {
  const text = await response.text().catch(() => "");

  if (!text) {
    return {};
  }

  try {
    const parsed = JSON.parse(text) as {
      error?: string;
      message?: string;
      details?: unknown;
    };
    const detailsObject =
      parsed.details && typeof parsed.details === "object"
        ? (parsed.details as Record<string, unknown>)
        : undefined;
    const retryAfterSeconds = firstFiniteSeconds(
      detailsObject?.retry_after,
      detailsObject?.retryAfter,
      detailsObject?.retry_after_seconds
    );
    const details =
      typeof parsed.details === "string"
        ? parsed.details
        : parsed.details
          ? JSON.stringify(parsed.details)
          : undefined;

    return {
      message: [parsed.message, parsed.error, details].filter(Boolean).join(" "),
      retryAfterSeconds
    };
  } catch {
    return { message: text.slice(0, 200) };
  }
}

function firstFiniteSeconds(...values: unknown[]) {
  for (const value of values) {
    const parsed = Number(value);

    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }

  return undefined;
}

export function toQuery(params: Record<string, string | number | undefined>) {
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      query.set(key, String(value));
    }
  }

  const serialized = query.toString();
  return serialized ? `?${serialized}` : "";
}
