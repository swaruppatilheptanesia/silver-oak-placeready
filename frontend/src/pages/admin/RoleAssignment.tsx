import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, KeyRound } from "lucide-react";
import { PageContainer } from "@/components/pr/kit";
import { AdminHeader, ROLE_LABEL } from "./AdminDashboard";
import { adminService, type AdminUserRow } from "@/services/placereadyService";

const FIXED_ROLES = [
  { key: "student", label: "Student", desc: "Takes drives, practice and mock interviews." },
  { key: "faculty_coordinator", label: "College Placement Coordinator", desc: "Reviews & mentors students in their scope." },
  { key: "tpo_employee", label: "TPO Coordinator", desc: "Authors drives, assessments and interviews." },
  { key: "tpo_admin", label: "TPO Head", desc: "Coordinator powers + overrides, config, deletion approval." },
  { key: "super_admin", label: "System Administrator", desc: "Platform governance — accounts, config, audit, deletion execution." },
];

export default function RoleAssignment() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [search]);

  const { data, isLoading } = useQuery({
    queryKey: ["pr", "admin-users", "roles", { search, page }],
    queryFn: () => adminService.getUsers({ page, limit: 20, search: search || undefined }),
  });
  const users = data?.data ?? [];
  const pagination = data?.pagination;

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <AdminHeader title="Role Assignment" desc="The five fixed platform roles. Read-only — role changes happen in the SOU portal." />

      <div className="mb-4 flex gap-[11px] rounded-[12px] border border-border bg-accent px-4 py-3.5">
        <KeyRound size={18} className="flex-none text-accent-foreground" />
        <span className="text-[13px] leading-relaxed text-foreground">
          <strong>Five fixed roles.</strong> No custom role creation. Roles are assigned in the SOU admin console; this view is read-only.
        </span>
      </div>

      <div className="mb-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {FIXED_ROLES.map((r) => (
          <div key={r.key} className="rounded-[12px] border border-border bg-card p-4">
            <div className="text-[13px] font-bold text-foreground">{r.label}</div>
            <div className="mt-1 text-[11.5px] leading-snug text-muted-foreground">{r.desc}</div>
          </div>
        ))}
      </div>

      <div className="mb-3 text-sm font-bold text-foreground">Users &amp; current roles</div>
      <div className="relative mb-3.5 max-w-[380px]">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a user…" className="h-10 w-full rounded-[var(--radius)] border border-input bg-card pl-[38px] pr-3.5 text-[13.5px] text-foreground outline-none" />
      </div>

      <div className="flex flex-col gap-2.5">
        {isLoading ? (
          <div className="rounded-[12px] border border-border bg-card p-8 text-center text-[13px] text-muted-foreground">Loading users…</div>
        ) : users.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-border bg-card p-8 text-center text-[13px] text-muted-foreground">No users match.</div>
        ) : (
          users.map((u: AdminUserRow) => (
            <div key={u.id} className="flex items-center gap-3.5 rounded-[12px] border border-border bg-card px-4 py-3.5">
              <div className="min-w-0 flex-1"><div className="truncate text-[13.5px] font-semibold text-foreground">{u.name}</div><div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{u.email}</div></div>
              <span className="flex-none text-[12.5px] font-semibold text-foreground">{ROLE_LABEL[u.role] ?? u.role}</span>
            </div>
          ))
        )}
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">{pagination?.total ?? users.length} users</span>
        {(pagination?.total_pages ?? 1) > 1 && (
          <div className="flex items-center gap-1.5">
            <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={!pagination?.has_prev} className="h-8 rounded-[9px] border border-border bg-card px-3 text-xs font-semibold text-foreground disabled:opacity-40">Prev</button>
            <span className="px-1 text-xs text-muted-foreground">{page} / {pagination?.total_pages ?? 1}</span>
            <button onClick={() => setPage((p) => p + 1)} disabled={!pagination?.has_next} className="h-8 rounded-[9px] border border-border bg-card px-3 text-xs font-semibold text-foreground disabled:opacity-40">Next</button>
          </div>
        )}
      </div>
    </PageContainer>
  );
}
