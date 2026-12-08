import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search, Lock } from "lucide-react";
import { PageContainer } from "@/components/pr/kit";
import { Pager, useDebouncedValue, usePagination } from "@/components/pr/Pager";
import { AdminHeader, ROLE_LABEL } from "./AdminDashboard";
import { adminService, type AdminUserRow } from "@/services/placereadyService";
import { cn } from "@/lib/utils";

const ROLE_FILTERS = [
  { key: "all", label: "All roles" },
  { key: "student", label: "Student" },
  { key: "faculty_coordinator", label: "College Coordinator" },
  { key: "tpo_employee", label: "TPO Coordinator" },
  { key: "tpo_admin", label: "TPO Head" },
  { key: "super_admin", label: "System Admin" },
];

function scopeOf(u: AdminUserRow): string {
  if (u.institutes && u.institutes.length) return u.institutes.join(", ");
  return u.designation ?? "—";
}

export default function UserManagement() {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const debouncedSearch = useDebouncedValue(search.trim());
  const { page, setPage, pageSize, setPageSize } = usePagination(20, [debouncedSearch, roleFilter]);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["pr", "admin-users", { search: debouncedSearch, roleFilter, page, pageSize }],
    queryFn: () =>
      adminService.getUsers({ page, limit: pageSize, search: debouncedSearch || undefined, role: roleFilter === "all" ? undefined : roleFilter }),
    placeholderData: keepPreviousData,
  });
  const users = data?.data ?? [];
  const pagination = data?.pagination;

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <AdminHeader title="User Management" desc="Platform accounts, read-only. Identity and account fields only — no performance data." />

      <div className="mb-4 flex gap-[11px] rounded-[12px] border border-border bg-popover px-4 py-3.5">
        <Lock size={18} className="flex-none text-muted-foreground" />
        <span className="text-[13px] leading-relaxed text-foreground">
          <strong>Managed in the SOU portal.</strong> Users and roles are owned by the university system — this view is read-only. Create, suspend, and role changes happen in the SOU admin console.
        </span>
      </div>

      <div className="mb-3.5 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] max-w-[380px] flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email…" className="h-10 w-full rounded-[var(--radius)] border border-input bg-card pl-[38px] pr-3.5 text-[13.5px] text-foreground outline-none" />
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {ROLE_FILTERS.map((r) => (
          <button key={r.key} onClick={() => setRoleFilter(r.key)} className={cn("rounded-full px-3.5 py-1.5 text-xs font-semibold", roleFilter === r.key ? "bg-foreground text-background" : "border border-border bg-card text-foreground")}>{r.label}</button>
        ))}
      </div>

      {isError ? (
        <div className="rounded-[var(--radius)] border border-dashed border-border bg-card p-9 text-center text-[13px] text-muted-foreground">Couldn't load users from the SOU portal. Check the connection and try again.</div>
      ) : (
        <div className="overflow-hidden rounded-[var(--radius)] border border-border bg-card shadow-sm">
          <div className="grid grid-cols-[1.5fr_1.9fr_1.1fr_1.4fr_0.8fr] gap-3 border-b border-border bg-popover px-[18px] py-3 text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">
            <span>Name</span><span>Email</span><span>Role</span><span>Scope</span><span>Status</span>
          </div>
          {isLoading ? (
            <div className="p-8 text-center text-[13px] text-muted-foreground">Loading users…</div>
          ) : users.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-muted-foreground">No users match.</div>
          ) : (
            users.map((u) => (
              <div key={u.id} className="grid grid-cols-[1.5fr_1.9fr_1.1fr_1.4fr_0.8fr] items-center gap-3 border-b border-border px-[18px] py-3 last:border-0">
                <span className="text-[13px] font-semibold text-foreground">{u.name}</span>
                <span className="truncate font-mono text-[11px] text-muted-foreground">{u.email}</span>
                <span className="text-xs text-foreground">{ROLE_LABEL[u.role] ?? u.role}</span>
                <span className="truncate text-xs text-muted-foreground">{scopeOf(u)}</span>
                <span><span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold", u.is_active === false ? "bg-[hsl(var(--muted)/0.4)] text-muted-foreground" : "bg-[hsl(var(--primary)/0.12)] text-primary")}>{u.is_active === false ? "Inactive" : "Active"}</span></span>
              </div>
            ))
          )}
        </div>
      )}

      <Pager page={page} total={pagination?.total ?? users.length} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} noun="users · read-only" />
    </PageContainer>
  );
}
