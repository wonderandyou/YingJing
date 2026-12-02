import type { ApiErrorBody } from "@/types";

export class ApiError extends Error {
  readonly raw: string;
  readonly status?: number;
  readonly code?: string;
  readonly detail?: string;

  constructor(message: string, raw?: string, status?: number, code?: string, detail?: string) {
    super(message);
    this.name = "ApiError";
    this.raw = raw ?? message;
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export function toErrorMessage(error: unknown): { message: string; raw: string; code?: string } {
  if (error instanceof ApiError) {
    return { message: error.message, raw: error.raw, code: error.code };
  }
  if (error instanceof Error) {
    return { message: error.message, raw: error.stack ?? error.message };
  }
  const raw = typeof error === "string" ? error : JSON.stringify(error);
  return { message: raw, raw };
}

export function parseApiError(status: number, text: string, parsed: unknown): ApiError {
  if (parsed && typeof parsed === "object" && "error" in parsed) {
    const body = parsed as ApiErrorBody;
    const err = body.error;
    return new ApiError(err.message, err.raw ?? text, status, err.code, err.detail);
  }
  if (parsed && typeof parsed === "object" && "detail" in parsed) {
    return new ApiError(String((parsed as { detail: unknown }).detail), text, status);
  }
  return new ApiError(`HTTP ${status}`, text || `HTTP ${status}`, status);
}
