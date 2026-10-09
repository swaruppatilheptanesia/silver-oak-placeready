import type { ApiResponse } from "./apiClient";
import { parseApiErrorEnvelope, type ApiErrorDetail } from "@/lib/apiError";

export class PrApiError extends Error {
  status: number;
  code: string;
  details: ApiErrorDetail[];
  constructor(message: string, status: number, code: string, details: ApiErrorDetail[] = []) {
    super(message);
    this.name = "PrApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Unwrap an ApiResponse, throwing a PrApiError on any non-2xx / transport error. */
export function unwrap<T>(res: ApiResponse<T>, fallback: string, okStatuses: number[] = [200, 201]): T {
  if (res.error || !okStatuses.includes(res.status)) {
    const parsed = parseApiErrorEnvelope(res.data, res.error ?? fallback);
    throw new PrApiError(parsed.message, res.status, parsed.code, parsed.details);
  }
  return res.data;
}

export function toQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const q = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  return q ? `?${q}` : "";
}
