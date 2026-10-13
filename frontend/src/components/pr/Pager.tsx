import { useEffect, useState } from "react";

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

/** "Showing X–Y of N · Prev 1 … 4 5 6 … 12 Next". Renders nothing when everything fits on one page. */
export function Pager({
  page,
  total,
  pageSize,
  onPage,
  noun,
}: {
  page: number;
  total: number;
  pageSize: number;
  onPage: (p: number) => void;
  noun: string;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const btn =
    "h-8 min-w-8 rounded-[9px] border border-border bg-card px-2.5 text-xs font-semibold text-foreground disabled:opacity-40";
  return (
    <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
      <span className="text-xs text-muted-foreground">
        Showing {from}–{to} of {total} {noun}
      </span>
      <div className="flex items-center gap-1.5">
        <button className={btn} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Prev
        </button>
        {pageWindow(page, totalPages).map((p, i) =>
          p === null ? (
            <span key={`gap-${i}`} className="px-1 text-xs text-muted-foreground">…</span>
          ) : (
            <button
              key={p}
              onClick={() => onPage(p)}
              className={
                p === page
                  ? "h-8 min-w-8 rounded-[9px] border border-primary bg-primary px-2.5 text-xs font-semibold text-primary-foreground"
                  : btn
              }
            >
              {p}
            </button>
          ),
        )}
        <button className={btn} disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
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
