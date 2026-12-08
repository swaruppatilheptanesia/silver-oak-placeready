import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { AppShell } from "@/components/AppShell";
import { landingForRole } from "@/lib/consoleNav";
import Login from "@/pages/Login";
import ContentPage from "@/pages/content/ContentPage";
import VideosPage from "@/pages/VideosPage";
import TpoDashboard from "@/pages/tpo/TpoDashboard";
import StudentsPage from "@/pages/tpo/StudentsPage";
import DrivesPage from "@/pages/tpo/DrivesPage";
import NudgesPage from "@/pages/tpo/NudgesPage";
import ReportsPage from "@/pages/tpo/ReportsPage";
import StudentHistoryPage from "@/pages/tpo/StudentHistoryPage";
import OverridesPage from "@/pages/tpo/OverridesPage";
import MockPage from "@/pages/tpo/MockPage";
import DataDeletionApprovals from "@/pages/tpo/DataDeletionApprovals";
import FacultyOverview from "@/pages/faculty/FacultyOverview";
import FacultyStudentsPage from "@/pages/faculty/FacultyStudentsPage";
import FacultyReviewPage from "@/pages/faculty/FacultyReviewPage";
import AdminDashboard from "@/pages/admin/AdminDashboard";
import UserManagement from "@/pages/admin/UserManagement";
import RoleAssignment from "@/pages/admin/RoleAssignment";
import SystemConfig from "@/pages/admin/SystemConfig";
import AuditLog from "@/pages/admin/AuditLog";
import DataDeletion from "@/pages/admin/DataDeletion";
import AiApprovals from "@/pages/admin/AiApprovals";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

/** Send "/" to the signed-in role's landing screen. */
function RoleLanding() {
  const { user } = useAuth();
  return <Navigate to={user ? landingForRole(user.role) : "/login"} replace />;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route
              element={
                <ProtectedRoute>
                  <AppShell />
                </ProtectedRoute>
              }
            >
              <Route path="/" element={<RoleLanding />} />

              {/* TPO console */}
              <Route path="/dashboard" element={<TpoDashboard />} />
              <Route path="/drives" element={<DrivesPage />} />
              <Route path="/content" element={<ContentPage />} />
              <Route path="/videos" element={<VideosPage />} />
              <Route path="/mock" element={<MockPage />} />
              <Route path="/students" element={<StudentsPage />} />
              <Route path="/students/:studentId/history" element={<StudentHistoryPage />} />
              <Route path="/nudges" element={<NudgesPage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/overrides" element={<OverridesPage />} />
              <Route path="/data-deletion" element={<DataDeletionApprovals />} />

              {/* Admin console */}
              <Route path="/admin" element={<AdminDashboard />} />
              <Route path="/admin/users" element={<UserManagement />} />
              <Route path="/admin/roles" element={<RoleAssignment />} />
              <Route path="/admin/config" element={<SystemConfig />} />
              <Route path="/admin/audit" element={<AuditLog />} />
              <Route path="/admin/deletion" element={<DataDeletion />} />
              <Route path="/admin/ai-approvals" element={<AiApprovals />} />

              {/* Faculty console */}
              <Route path="/faculty" element={<FacultyOverview />} />
              <Route path="/faculty/students" element={<FacultyStudentsPage />} />
              <Route path="/faculty/students/:studentId/history" element={<StudentHistoryPage />} />
              <Route path="/faculty/review" element={<FacultyReviewPage />} />
              <Route path="/faculty/reports" element={<ReportsPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster richColors position="top-right" />
      </AuthProvider>
    </QueryClientProvider>
  );
}
