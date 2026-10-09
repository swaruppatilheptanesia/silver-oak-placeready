import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, LogOut, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { roleLabel } from "@/lib/consoleNav";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "U";
}

/**
 * Header user menu — avatar chip → dropdown with the signed-in identity and a destructive Logout.
 * Shared by every console (tpo / faculty / admin) via AppShell. Mirrors the SOU portal's UserMenu;
 * logout is immediate (no confirm), matching that portal. No "Change Password" entry — PlaceReady has
 * no change-password backend (credentials are SOU-owned).
 */
export function UserMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  if (!user) return null;

  const label = roleLabel(user.role);

  async function onLogout() {
    setLoggingOut(true);
    try {
      await logout();
      navigate("/login", { replace: true });
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className={cn(
            "flex h-10 flex-none items-center gap-2 rounded-full border border-border bg-card pl-1 pr-1 outline-none md:pr-2.5",
            "transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring",
          )}
        >
          <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-accent text-[12.5px] font-bold text-accent-foreground">
            {initials(user.name)}
          </span>
          <span className="hidden max-w-[140px] truncate text-[13px] font-semibold text-foreground md:block">{user.name}</span>
          <ChevronDown size={15} className="hidden flex-none text-muted-foreground md:block" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col">
            <span className="truncate text-sm font-semibold text-foreground">{user.name}</span>
            <span className="truncate text-xs text-muted-foreground">{label}</span>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={loggingOut}
          onSelect={(event) => {
            event.preventDefault();
            void onLogout();
          }}
          className="text-destructive focus:text-destructive"
        >
          {loggingOut ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LogOut className="mr-2 h-4 w-4" />}
          Logout
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
