import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search, Lock } from "lucide-react";
import { PageContainer } from "@/components/pr/kit";
import { Pager, useDebouncedValue, usePagination } from "@/components/pr/Pager";
import { AdminHeader, relTime } from "./AdminDashboard";
import { adminService } from "@/services/placereadyService";
import { cn } from "@/lib/utils";

const tierPill = (t: string) => (t === "privileged" ? "bg-[hsl(var(--secondary)/0.12)] text-secondary" : "bg-[hsl(var(--muted)/0.4)] text-muted-foreground");
const TIERS = [
  { key: "all", label: "All" },
  { key: "privileged", label: "Privileged" },
  { key: "standard", label: "Standard" },
] as const;

export default function AuditLog() {
  const [search, setSearch] = useState("");
  const [tier, setTier] = useState<"all" | "standard" | "privileged">("all");
  const debouncedSearch = useDebouncedValue(search.trim());
  const { page, setPage, pageSize, setPageSize } = usePagination(20, [debouncedSearch, tier]);

  const { data, isLoading } = useQuery({
    queryKey: ["pr", "admin-audit", { search: debouncedSearch, tier, page, pageSize }],
    queryFn: () =>
      adminService.getAudit({ page, limit: pageSize, search: debouncedSearch || undefined, tier: tier === "all" ? undefined : tier }),
    placeholderData: keepPreviousData,
  });
  const rows = data?.data ?? [];
  const pagination = data?.pagination;

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <AdminHeader title="Audit Log" desc="Immutable record of every privileged action." />

      <div className="mb-4 flex gap-[11px] rounded-[12px] border border-[hsl(var(--secondary)/0.3)] bg-[hsl(var(--secondary)/0.08)] px-4 py-3.5">
        <Lock size={18} className="flex-none text-secondary" />
        <span className="text-[13px] leading-relaxed text-foreground">
          <strong>Audit entries are immutable.</strong> Append-only — no user, including the administrator, can modify or delete them. Tiered retention: standard 3yr · privileged 7yr.
        </span>
      </div>

      <div className="relative mb-3.5 max-w-[380px]">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter by actor, action or target…" className="h-10 w-full rounded-[var(--radius)] border border-input bg-card pl-[38px] pr-3.5 text-[13.5px] text-foreground outline-none" />
      </div>
      <div className="mb-3.5 flex flex-wrap gap-2">
        {TIERS.map((c) => (
          <button key={c.key} onClick={() => setTier(c.key)} className={cn("rounded-full px-3.5 py-1.5 text-xs font-semibold", tier === c.key ? "bg-foreground text-background" : "border border-border bg-card text-foreground")}>{c.label}</button>
        ))}
      </div>

      {isLoading ? (
        <div className="rounded-[13px] border border-border bg-card p-7 text-center text-[13px] text-muted-foreground">Loading audit log…</div>
      ) : rows.length === 0 ? (
        <div className="rounded-[13px] border border-dashed border-border bg-card p-7 text-center text-[13px] text-muted-foreground">No audit entries match this search or tier.</div>
      ) : (
        <div className="overflow-hidden rounded-[var(--radius)] border border-border bg-card shadow-sm">
          <div className="grid grid-cols-[1.1fr_1.4fr_1.7fr_1.4fr_0.7fr] gap-3 border-b border-border bg-popover px-[18px] py-3 text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">
            <span>When</span><span>Actor / role</span><span>Action</span><span>Target / reason</span><span>Tier</span>
          </div>
          <div>
            {rows.map((e) => (
              <div key={e.id} className="grid grid-cols-[1.1fr_1.4fr_1.7fr_1.4fr_0.7fr] items-start gap-3 border-b border-border px-[18px] py-3 last:border-0">
                <span className="font-mono text-[11px] text-muted-foreground">{relTime(e.created_at)}</span>
                <span className="min-w-0"><span className="block truncate text-[12.5px] font-semibold text-foreground">{e.actor_email ?? "system"}</span><span className="block text-[10.5px] text-muted-foreground">{e.actor_role ?? ""}</span></span>
                <span className="text-[12.5px] leading-snug text-foreground">{e.action}</span>
                <span className="min-w-0"><span className="block truncate text-xs text-foreground">{e.target ?? "—"}</span>{e.reason && <span className="mt-0.5 block text-[11px] italic leading-snug text-muted-foreground">"{e.reason}"</span>}</span>
                <span><span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold capitalize", tierPill(e.tier))}>{e.tier}</span></span>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="mt-3 text-xs text-muted-foreground">Read-only · append-only.</p>
      <Pager className="mt-1.5 flex flex-wrap items-center justify-between gap-3" page={page} total={pagination?.total ?? rows.length} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} noun="entries" />
    </PageContainer>
  );
}
