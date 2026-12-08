import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { notificationService, type PrNotification } from "@/services/placereadyService";
import { useAuth } from "@/contexts/AuthContext";
import { consoleForRole } from "@/lib/consoleNav";
import { cn } from "@/lib/utils";

const QUERY_KEY = ["pr", "notifications", "mine"];

function timeAgo(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "2-digit", month: "short" });
}

/**
 * Staff notification bell (Batch J — SR 28): unread badge, the latest notifications, mark-read, and
 * click-through to the page the notification is about. Polls every minute.
 */
export function NotificationBell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const kind = user ? consoleForRole(user.role) : "tpo";
  const q = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => notificationService.mine({ limit: 15 }),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: QUERY_KEY });
  const readMut = useMutation({ mutationFn: (id: string) => notificationService.markRead(id), onSuccess: refresh });
  const readAllMut = useMutation({ mutationFn: () => notificationService.markAllRead(), onSuccess: refresh });

  const items = q.data?.data ?? [];
  const unread = q.data?.unread_count ?? 0;

  /** Where a notification leads in this console (null = no page). */
  const target = (n: PrNotification): string | null => {
    const d = n.data ?? {};
    if (kind === "faculty") {
      if (d.route === "mock_review") return "/faculty/review";
      if (d.student_id) return `/faculty/students/${d.student_id}/history`;
      return null;
    }
    if (d.route === "mock_review") return d.session_id ? `/mock?session=${d.session_id}` : "/mock";
    if (d.route === "deletion") return kind === "admin" ? "/admin/deletion" : "/data-deletion";
    if (d.drive_id && (d.route === "grading" || d.route === "interviews")) return `/drives?drive=${d.drive_id}&tab=${d.route}`;
    if (d.drive_id) return `/drives?drive=${d.drive_id}`;
    if (d.student_id) return `/students/${d.student_id}/history`;
    return null;
  };

  const open = (n: PrNotification) => {
    if (!n.read) readMut.mutate(n.id);
    const to = target(n);
    if (to) navigate(to);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
          className="relative flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-foreground"
        >
          <Bell size={18} />
          {unread > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-secondary px-1 text-[10.5px] font-bold text-secondary-foreground">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[380px] p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="text-[13.5px] font-semibold text-foreground">Notifications</div>
          {unread > 0 && (
            <button
              onClick={() => readAllMut.mutate()}
              disabled={readAllMut.isPending}
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-primary disabled:opacity-50"
            >
              <CheckCheck size={14} /> Mark all read
            </button>
          )}
        </div>
        <div className="max-h-[420px] overflow-y-auto">
          {q.isLoading && <div className="px-4 py-6 text-center text-[12.5px] text-muted-foreground">Loading…</div>}
          {q.isError && <div className="px-4 py-6 text-center text-[12.5px] text-destructive">Couldn't load notifications.</div>}
          {!q.isLoading && !q.isError && items.length === 0 && (
            <div className="px-4 py-8 text-center text-[12.5px] text-muted-foreground">You're all caught up.</div>
          )}
          {items.map((n) => (
            <button
              key={n.id}
              onClick={() => open(n)}
              className={cn(
                "flex w-full gap-2.5 border-b border-border/60 px-4 py-3 text-left last:border-b-0 hover:bg-accent/50",
                !n.read && "bg-primary/[0.04]",
              )}
            >
              <span className={cn("mt-1.5 h-2 w-2 flex-none rounded-full", n.read ? "bg-transparent" : "bg-primary")} />
              <span className="min-w-0 flex-1">
                <span className={cn("block text-[13px] leading-snug text-foreground", !n.read && "font-semibold")}>{n.title}</span>
                {n.body && <span className="mt-0.5 line-clamp-2 block text-[12px] leading-snug text-muted-foreground">{n.body}</span>}
                <span className="mt-1 block text-[11px] text-muted-foreground">{timeAgo(n.created_at)}</span>
              </span>
            </button>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
