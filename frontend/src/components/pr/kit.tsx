import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Standard page padding + centered max width (prototype: padding:24px 32px; max-width ~1080px). */
export function PageContainer({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mx-auto w-full max-w-[1120px] px-8 py-7", className)}>{children}</div>;
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-serif text-[26px] font-semibold leading-tight text-foreground">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 className="font-serif text-lg font-semibold text-foreground">{title}</h2>
      {action}
    </div>
  );
}

/** KPI card — mono numeral, warn tints it to the deep-red secondary (prototype facStats/tpo KPIs). */
export function StatCard({
  label,
  value,
  sub,
  warn = false,
}: {
  label: string;
  value: string | number;
  sub?: string;
  warn?: boolean;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
      <div
        className={cn("mt-2 font-mono text-3xl font-bold leading-none", warn ? "text-secondary" : "text-primary")}
      >
        {value}
      </div>
      {sub && <div className="mt-2 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

const chipTones: Record<string, string> = {
  primary: "bg-primary/12 text-primary",
  secondary: "bg-secondary/12 text-secondary",
  accent: "bg-accent text-accent-foreground",
  muted: "bg-muted/40 text-muted-foreground",
  outline: "border border-border text-foreground",
};

export function Chip({
  children,
  tone = "accent",
  className,
}: {
  children: ReactNode;
  tone?: keyof typeof chipTones;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
        chipTones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Readiness status → tone + label (prototype bands: >=75 On track, >=58 Needs work, else At risk). */
export function statusTone(status: string): { tone: keyof typeof chipTones; label: string } {
  const s = status.toLowerCase();
  if (s.includes("track")) return { tone: "primary", label: status };
  if (s.includes("risk")) return { tone: "secondary", label: status };
  return { tone: "muted", label: status };
}

/** Conic-gradient readiness ring, 0–100. */
export function ReadinessRing({ value, size = 96, label }: { value: number; size?: number; label?: string }) {
  const pct = Math.max(0, Math.min(100, value));
  const track = "hsl(var(--muted) / 0.35)";
  const fill = pct >= 75 ? "hsl(var(--primary))" : pct >= 58 ? "hsl(var(--chart-3))" : "hsl(var(--secondary))";
  const thickness = Math.round(size * 0.12);
  return (
    <div
      className="relative flex items-center justify-center rounded-full"
      style={{ width: size, height: size, background: `conic-gradient(${fill} ${pct * 3.6}deg, ${track} 0deg)` }}
    >
      <div
        className="flex flex-col items-center justify-center rounded-full bg-card"
        style={{ width: size - thickness * 2, height: size - thickness * 2 }}
      >
        <span className="font-mono text-xl font-bold text-foreground">{Math.round(pct)}</span>
        {label && <span className="text-[10px] text-muted-foreground">{label}</span>}
      </div>
    </div>
  );
}

/** Segmented distribution bar (On track / Needs work / At risk). */
export function DistributionBar({ onTrack, needsWork, atRisk }: { onTrack: number; needsWork: number; atRisk: number }) {
  const total = Math.max(1, onTrack + needsWork + atRisk);
  const seg = (n: number, color: string) =>
    n > 0 ? <div style={{ width: `${(n / total) * 100}%`, background: color }} /> : null;
  return (
    <div className="flex h-2.5 w-full overflow-hidden rounded-full">
      {seg(onTrack, "hsl(var(--primary))")}
      {seg(needsWork, "hsl(var(--chart-3))")}
      {seg(atRisk, "hsl(var(--secondary))")}
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center">
      <p className="text-sm font-medium text-foreground">{title}</p>
      {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}
