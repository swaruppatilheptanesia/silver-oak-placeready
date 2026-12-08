import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Shield, Lock } from "lucide-react";
import { PageContainer } from "@/components/pr/kit";
import { adminService, aiApprovalService } from "@/services/placereadyService";

/** SOU role key → display label (the 5 fixed roles + the two non-console roles for completeness). */
export const ROLE_LABEL: Record<string, string> = {
  student: "Student",
  faculty_coordinator: "College Placement Coordinator",
  tpo_employee: "TPO Coordinator",
  tpo_admin: "TPO Head",
  super_admin: "System Administrator",
  management: "Management",
  recruiter: "Recruiter",
};

function AdminHeader({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="mb-[22px] flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">{title}</h1>
        <p className="mt-[7px] max-w-[600px] text-sm leading-relaxed text-muted-foreground">{desc}</p>
      </div>
      <span className="inline-flex flex-none items-center gap-[7px] rounded-full border border-border bg-popover px-[13px] py-[7px] text-[11px] font-semibold uppercase tracking-wide text-foreground">
        <Lock size={13} /> Platform plumbing only
      </span>
    </div>
  );
}
export { AdminHeader };

export function relTime(iso?: string | null) {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export default function AdminDashboard() {
  const { data, isLoading } = useQuery({ queryKey: ["pr", "admin-dashboard"], queryFn: () => adminService.getDashboard() });

  const aiQ = useQuery({
    queryKey: ["pr", "ai-approvals", "dashboard-count"],
    queryFn: () => aiApprovalService.list({ status: "pending", limit: 1 }),
  });

  const kpis: { label: string; value: number; sub: string; to?: string }[] = [
    { label: "Platform users", value: data?.kpis.platform_users ?? 0, sub: "students + operators" },
    { label: "Pending deletions", value: data?.kpis.pending_deletions ?? 0, sub: "requested / approved" },
    { label: "Audit events", value: data?.kpis.audit_events ?? 0, sub: "immutable" },
    { label: "Pending AI approvals", value: aiQ.data?.counts.pending ?? 0, sub: "open AI Round Approvals →", to: "/admin/ai-approvals" },
  ];
  const byRole = Object.entries(data?.users_by_role ?? {});
  const health = [
    { label: "Database", status: data?.health.database === "ok" ? "Operational" : "Down", ok: data?.health.database === "ok" },
    { label: "Service", status: data?.health.service === "ok" ? "Operational" : "Down", ok: data?.health.service === "ok" },
    { label: "Storage (India region)", status: "Operational", ok: true },
  ];

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <AdminHeader title="Platform Overview" desc="System health, usage, and governance at a glance." />

      <div className="mb-[18px] flex gap-[11px] rounded-[12px] border border-border bg-popover px-4 py-3.5">
        <Shield size={18} className="flex-none text-muted-foreground" />
        <span className="text-[13px] leading-relaxed text-foreground">
          <strong>Admin / operator wall.</strong> No readiness scores, student performance or JD content appear on admin screens — by design. Admin manages accounts, config, audit and deletion execution, plus one exception: approving AI interview rounds (AI Round Approvals), which shows each student's drive and stage progress.
        </span>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {kpis.map((k) => {
          const body = (
            <>
              <div className="text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">{k.label}</div>
              <div className="mt-2 font-mono text-3xl font-bold leading-none text-foreground">{isLoading ? "—" : k.value}</div>
              <div className="mt-1.5 text-[11.5px] text-muted-foreground">{k.sub}</div>
            </>
          );
          const cls = "rounded-[var(--radius)] border border-border bg-card p-[18px] shadow-sm";
          return k.to ? (
            <Link key={k.label} to={k.to} className={`${cls} block transition-colors hover:border-primary`}>{body}</Link>
          ) : (
            <div key={k.label} className={cls}>{body}</div>
          );
        })}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="System health">
          {health.map((h) => (
            <div key={h.label} className="flex items-center gap-[11px]">
              <span className={`h-[9px] w-[9px] rounded-full ${h.ok ? "bg-primary" : "bg-destructive"}`} />
              <span className="flex-1 text-[13px] text-foreground">{h.label}</span>
              <span className={`text-xs font-semibold ${h.ok ? "text-primary" : "text-destructive"}`}>{h.status}</span>
            </div>
          ))}
        </Card>
        <Card title="Users by role">
          {byRole.length === 0 ? (
            <div className="text-[12.5px] text-muted-foreground">{isLoading ? "Loading…" : "No users returned."}</div>
          ) : (
            byRole.map(([role, count]) => (
              <div key={role} className="flex items-center justify-between">
                <span className="text-[13px] text-foreground">{ROLE_LABEL[role] ?? role}</span>
                <span className="font-mono text-[13px] font-bold text-foreground">{count}</span>
              </div>
            ))
          )}
        </Card>
      </div>

      <div className="mt-4">
        <Card title="Recent admin activity">
          {(data?.recent_activity ?? []).length === 0 ? (
            <div className="text-[12.5px] text-muted-foreground">{isLoading ? "Loading…" : "No governance activity yet."}</div>
          ) : (
            data!.recent_activity.map((a) => (
              <div key={a.id} className="flex gap-[11px]">
                <span className="mt-[5px] h-[7px] w-[7px] flex-none rounded-full bg-foreground" />
                <div>
                  <div className="text-[12.5px] leading-snug text-foreground">{a.action}{a.target ? ` · ${a.target}` : ""}</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">{a.actor_email ?? "system"} · {relTime(a.created_at)}</div>
                </div>
              </div>
            ))
          )}
        </Card>
      </div>
    </PageContainer>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
      <div className="mb-3.5 text-[13px] font-bold text-foreground">{title}</div>
      <div className="flex flex-col gap-[13px]">{children}</div>
    </div>
  );
}
