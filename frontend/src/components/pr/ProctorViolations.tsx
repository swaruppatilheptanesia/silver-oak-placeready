import { useState } from "react";
import { ShieldAlert } from "lucide-react";
import type { ProctorViolation, SubmitReason } from "@/services/placereadyService";
import { cn } from "@/lib/utils";

const TYPE_LABEL: Record<ProctorViolation["type"], string> = {
  app_switch: "Left the app",
  paste_blocked: "Paste blocked",
};

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function fmtAway(sec: number): string {
  return sec < 60 ? `${sec}s away` : `${Math.floor(sec / 60)}m ${sec % 60}s away`;
}

/**
 * SR 39 proctoring summary for one test attempt: app-switch count (red at the limit), an
 * "Auto-submitted" badge, and — on click — the event log (time, type, time away).
 */
export function ProctorViolations({
  count = 0,
  violations = [],
  submitReason,
  max,
}: {
  count?: number;
  violations?: ProctorViolation[];
  submitReason?: SubmitReason | null;
  /** Stage limit, when known (0 = log only). */
  max?: number | null;
}) {
  const [open, setOpen] = useState(false);
  const pastes = violations.filter((v) => v.type === "paste_blocked").length;
  const auto = submitReason === "violations";
  if (!count && !pastes && !auto) return <span className="text-muted-foreground">—</span>;
  const atLimit = auto || (max != null && max > 0 && count >= max);

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <span className="inline-flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          disabled={!violations.length}
          title={violations.length ? "Show the proctoring log" : undefined}
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold",
            atLimit ? "bg-destructive/10 text-destructive" : "bg-[hsl(var(--secondary)/0.12)] text-secondary",
          )}
        >
          <ShieldAlert size={11} />
          {count} app switch{count === 1 ? "" : "es"}
          {pastes > 0 && ` · ${pastes} paste${pastes === 1 ? "" : "s"}`}
        </button>
        {auto && <span className="rounded-full bg-destructive px-2 py-0.5 text-[10px] font-bold text-destructive-foreground">Auto-submitted</span>}
      </span>
      {open && violations.length > 0 && (
        <ul className="text-[11px] text-muted-foreground">
          {violations.map((v, i) => (
            <li key={i}>
              {fmtTime(v.at)} · {TYPE_LABEL[v.type] ?? v.type}
              {v.away_sec != null && ` · ${fmtAway(v.away_sec)}`}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
