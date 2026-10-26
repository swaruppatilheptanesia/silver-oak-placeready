import { NavLink, Outlet, useLocation } from "react-router-dom";
import { Search, Bell } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermission } from "@/lib/permissions";
import { consoleForRole, navForConsole, isHead, type NavItem } from "@/lib/consoleNav";
import { useQuery } from "@tanstack/react-query";
import { mockService } from "@/services/placereadyService";
import { UserMenu } from "./UserMenu";
import { cn } from "@/lib/utils";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "U";
}

export function AppShell() {
  const { user } = useAuth();
  const location = useLocation();
  const kind = user ? consoleForRole(user.role) : "tpo";
  // Faculty nav badge = their students' mock interviews awaiting review (SR 41).
  const queueQ = useQuery({
    queryKey: ["pr", "faculty", "review-queue", "submitted"],
    queryFn: () => mockService.reviewQueue("submitted"),
    enabled: kind === "faculty",
    staleTime: 60_000,
  });
  if (!user) return null;

  const head = isHead(user.role);
  const surfaceLabel = kind === "faculty" ? "Faculty" : kind === "admin" ? "Admin Console" : null;
  const pendingReviews = kind === "faculty" ? queueQ.data?.length ?? 0 : 0;
  const items = navForConsole(kind).filter((item: NavItem) => {
    if (item.headOnly && !head) return false;
    return hasPermission(user.permissions, item.module, "can_view", user.role);
  });

  return (
    <div className="flex min-h-screen">
      {/* Sidebar — exact to prototype: 256px, P-logo, pill-ish nav rows, persona footer. */}
      <aside className="flex w-64 flex-none flex-col border-r border-sidebar-border bg-sidebar">
        <div className="border-b border-sidebar-border px-5 pb-4 pt-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-primary font-serif text-[15px] font-bold text-primary-foreground">
              P
            </div>
            <div className="font-serif text-[17px] font-semibold text-sidebar-foreground">PlaceReady</div>
          </div>
          {surfaceLabel && (
            <div className="mt-1.5 pl-[42px] text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {surfaceLabel}
            </div>
          )}
        </div>
        <nav className="flex flex-1 flex-col gap-[3px] overflow-y-auto p-3">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/dashboard" || item.to === "/admin" || item.to === "/faculty"}
              className={({ isActive }) =>
                cn(
                  "flex w-full items-center gap-[11px] rounded-[10px] px-3 py-2.5 text-[13.5px] font-semibold transition-colors",
                  isActive
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-sidebar-foreground hover:bg-sidebar-accent/60",
                )
              }
            >
              <item.icon size={18} className="flex-none" />
              <span className="truncate">{item.label}</span>
              {item.to === "/faculty/review" && pendingReviews > 0 && (
                <span className="ml-auto flex h-5 min-w-5 flex-none items-center justify-center rounded-full bg-secondary px-1.5 text-[11px] font-bold text-secondary-foreground">
                  {pendingReviews}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center gap-2.5 border-t border-sidebar-border p-3.5">
          <div className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-accent text-[13px] font-bold text-accent-foreground">
            {initials(user.name)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold text-sidebar-foreground">{user.name}</div>
            <div className="truncate text-[11.5px] capitalize text-muted-foreground">
              {user.designation || user.role.replace(/_/g, " ")}
            </div>
          </div>
        </div>
      </aside>

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 flex-none items-center gap-4 border-b border-border bg-card px-6">
          {kind === "admin" ? (
            <>
              {/* Operator wall — no search, no notification bell. */}
              <div className="flex-1 text-[13px] font-medium text-muted-foreground">
                Silver Oak University · Platform administration
              </div>
              <UserMenu />
            </>
          ) : kind === "faculty" ? (
            <>
              {/* The screen title lives in the page body. */}
              <div className="flex-1" />
              <UserMenu />
            </>
          ) : (
            <>
              <div className="relative max-w-[420px] flex-1">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  placeholder="Search students by name or roll…"
                  className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-3 text-[13.5px] outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="ml-auto flex items-center gap-4">
                <button className="relative flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-foreground">
                  <Bell size={18} />
                </button>
                <UserMenu />
              </div>
            </>
          )}
        </header>

        <main className="relative flex-1 overflow-y-auto bg-background">
          <div key={location.pathname} className="animate-page-fade-in">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
