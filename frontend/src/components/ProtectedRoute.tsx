import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import type { AuthRole } from "@/services/authService";

// The web console is for staff only — students use the mobile app.
const CONSOLE_ROLES: AuthRole[] = [
  "tpo_admin",
  "tpo_employee",
  "faculty_coordinator",
  "management",
  "super_admin",
];

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-muted-foreground">
        Loading…
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (!CONSOLE_ROLES.includes(user.role)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-2 px-6 text-center">
        <h1 className="font-serif text-2xl font-semibold">Not available here</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          The PlaceReady web console is for TPO, Faculty and Admin staff. Students use the
          PlaceReady mobile app.
        </p>
      </div>
    );
  }
  return <>{children}</>;
}
