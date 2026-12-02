import { apiBaseUrl } from "@/api/config";
import { ApiError, parseApiError } from "@/api/errors";

export async function requestJson<T>(path: string, init: RequestInit = {}, timeoutMs = 20000): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = new Headers(init.headers);
    if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const response = await fetch(`${apiBaseUrl()}${path}`, { ...init, headers, signal: controller.signal });
    const text = await response.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        parsed = text;
      }
    }
    if (!response.ok) throw parseApiError(response.status, text, parsed);
    return parsed as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError("请求超时", "AbortError: request timeout");
    }
    const raw = error instanceof Error ? error.message : String(error);
    throw new ApiError(`无法连接后端（${apiBaseUrl()}）`, raw, undefined, "INTERNAL");
  } finally {
    window.clearTimeout(timer);
  }
}
