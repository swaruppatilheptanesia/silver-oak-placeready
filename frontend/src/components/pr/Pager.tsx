import { useCallback, useEffect, useRef, useState } from "react";

/** Page numbers to show: always first/last, a window around the current page, gaps as null. */
function pageWindow(page: number, totalPages: number): (number | null)[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const keep = new Set([1, totalPages, page - 1, page, page + 1]);
  const out: (number | null)[] = [];
  for (let p = 1; p <= totalPages; p++) {
    if (keep.has(p)) out.push(p);
    else if (out[out.length - 1] !== null) out.push(null);
  }
  return out;
}

export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;

/**
 * SR 51: the one pager every console list uses.
 * "Showing X–Y of N noun · [20 per page] · Prev 1 … 4 5 6 … 12 Next".
 * - The count is always shown (even on a single page); nothing renders only when the list is empty.
 * - Pass `onPageSize` to offer the records-per-page select (10/20/50/100).
 * - A page past the end (e.g. after a delete or a filter change) is clamped back to the last page.
 */
export function Pager({
  page,
  total,
  pageSize,
  onPage,
  onPageSize,
  noun,
  className,
  pageSizeOptions = PAGE_SIZE_OPTIONS,
}: {
  page: number;
  total: number;
  pageSize: number;
  onPage: (p: number) => void;
  onPageSize?: (size: number) => void;
  noun: string;
  className?: string;
  /** Records-per-page choices (default 10/20/50/100). */
  pageSizeOptions?: readonly number[];
}) {
  const size = Number.isFinite(pageSize) && pageSize > 0 ? Math.floor(pageSize) : 20;
  const totalPages = Math.max(1, Math.ceil(total / size));
  useEffect(() => {
    if (total > 0 && page > totalPages) onPage(totalPages);
  }, [page, totalPages, total, onPage]);
  if (total <= 0) return null;
  const current = Math.min(Math.max(1, page), totalPages);
  const from = (current - 1) * size + 1;
  const to = Math.min(total, current * size);
  const btn =
    "h-8 min-w-8 rounded-[9px] border border-border bg-card px-2.5 text-xs font-semibold text-foreground disabled:opacity-40";
  return (
    <div className={className ?? "mt-3.5 flex flex-wrap items-center justify-between gap-3"}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs text-muted-foreground">
          Showing {from}–{to} of {total} {noun}
        </span>
        {onPageSize && (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <select
              aria-label="Records per page"
              value={size}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (n > 0) onPageSize(n);
              }}
              className="h-8 rounded-[9px] border border-border bg-card px-2 text-xs font-semibold text-foreground outline-none"
            >
              {(pageSizeOptions.includes(size) ? pageSizeOptions : [...pageSizeOptions, size].sort((a, b) => a - b)).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            per page
          </label>
        )}
      </div>
      {totalPages > 1 && (
        <div className="flex items-center gap-1.5">
          <button className={btn} disabled={current <= 1} onClick={() => onPage(current - 1)}>
            Prev
          </button>
          {pageWindow(current, totalPages).map((p, i) =>
            p === null ? (
              <span key={`gap-${i}`} className="px-1 text-xs text-muted-foreground">…</span>
            ) : (
              <button
                key={p}
                onClick={() => onPage(p)}
                aria-current={p === current ? "page" : undefined}
                className={
                  p === current
                    ? "h-8 min-w-8 rounded-[9px] border border-primary bg-primary px-2.5 text-xs font-semibold text-primary-foreground"
                    : btn
                }
              >
                {p}
              </button>
            ),
          )}
          <button className={btn} disabled={current >= totalPages} onClick={() => onPage(current + 1)}>
            Next
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Page + page-size state for a list. Changing the page size jumps back to page 1;
 * pass `resetKey` (e.g. the debounced search + filters) to also jump back when the filters change.
 */
export function usePagination(initialPageSize = 20, resetKey?: unknown) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(initialPageSize);
  const key = JSON.stringify(resetKey ?? null);
  const lastKey = useRef(key);
  useEffect(() => {
    if (lastKey.current !== key) {
      lastKey.current = key;
      setPage(1);
    }
  }, [key]);
  const setPageSize = useCallback((n: number) => {
    setPageSizeState(n);
    setPage(1);
  }, []);
  /** Slice of `rows` for the current page — for lists the API returns in full. */
  const slice = useCallback(<T,>(rows: T[]) => rows.slice((page - 1) * pageSize, page * pageSize), [page, pageSize]);
  return { page, setPage, pageSize, setPageSize, slice };
}

/** Debounced copy of a value — keeps search inputs from firing a request on every keystroke. */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}
