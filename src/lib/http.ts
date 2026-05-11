import { REQUEST_TIMEOUT_MS } from "@/lib/config";

export class UpstreamError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly upstream?: string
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
      throw new UpstreamError(
        `${options.upstream ?? "upstream"} returned HTTP ${response.status}`,
        response.status,
        options.upstream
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
