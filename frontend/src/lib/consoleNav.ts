import {
  LayoutGrid,
  Briefcase,
  Library,
  PlayCircle,
  Mic,
  Users,
  Bell,
  Download,
  ShieldAlert,
  KeyRound,
  Settings,
  ScrollText,
  Trash2,
  SquarePen,
  BadgeCheck,
  type LucideIcon,
} from "lucide-react";
import type { AuthRole } from "@/services/authService";

export type ConsoleKind = "tpo" | "faculty" | "admin";

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** RBAC gate — item hidden unless the user can view (super_admin bypass in hasPermission). */
  module: string;
  headOnly?: boolean;
}

// Nav definitions mirror the prototype exactly (tpoDefs / adminDefs / navDefs).
export const TPO_NAV: NavItem[] = [
  { label: "Dashboard", to: "/dashboard", icon: LayoutGrid, module: "pr_readiness" },
  { label: "Drives", to: "/drives", icon: Briefcase, module: "pr_drive_tests" },
  { label: "Mock Interviews", to: "/mock", icon: Mic, module: "pr_mock_interviews" },
  { label: "Question Banks", to: "/content", icon: Library, module: "pr_question_banks" },
  { label: "Training Resources Library", to: "/videos", icon: PlayCircle, module: "pr_practice_videos" },
  { label: "Students", to: "/students", icon: Users, module: "students" },
  { label: "Notifications & Nudges", to: "/nudges", icon: Bell, module: "pr_nudges" },
  { label: "Reports & Exports", to: "/reports", icon: Download, module: "pr_readiness" },
  { label: "Overrides", to: "/overrides", icon: ShieldAlert, module: "pr_overrides", headOnly: true },
  { label: "Data Deletion", to: "/data-deletion", icon: Trash2, module: "pr_data_deletion", headOnly: true },
];

export const ADMIN_NAV: NavItem[] = [
  { label: "Dashboard", to: "/admin", icon: LayoutGrid, module: "pr_config" },
  { label: "User Management", to: "/admin/users", icon: Users, module: "users" },
  { label: "Role Assignment", to: "/admin/roles", icon: KeyRound, module: "permissions" },
  { label: "System Config", to: "/admin/config", icon: Settings, module: "pr_config" },
  { label: "AI Round Approvals", to: "/admin/ai-approvals", icon: BadgeCheck, module: "pr_overrides" },
  { label: "Audit Log", to: "/admin/audit", icon: ScrollText, module: "audit_logs" },
  { label: "Data Deletion", to: "/admin/deletion", icon: Trash2, module: "pr_data_deletion" },
];

export const FACULTY_NAV: NavItem[] = [
  { label: "Overview", to: "/faculty", icon: LayoutGrid, module: "pr_readiness" },
  { label: "My Students", to: "/faculty/students", icon: Users, module: "students" },
  { label: "Review Queue", to: "/faculty/review", icon: SquarePen, module: "pr_reviews" },
  { label: "Reports", to: "/faculty/reports", icon: Download, module: "pr_readiness" },
];

/** Which console a role lands in. management rides the TPO console (analytics, read-mostly). */
export function consoleForRole(role: AuthRole): ConsoleKind {
  if (role === "super_admin") return "admin";
  if (role === "faculty_coordinator") return "faculty";
  return "tpo"; // tpo_admin (Head), tpo_employee (Coordinator), management
}

export function navForConsole(kind: ConsoleKind): NavItem[] {
  return kind === "admin" ? ADMIN_NAV : kind === "faculty" ? FACULTY_NAV : TPO_NAV;
}

/** Landing path for a role = first nav item of its console. */
export function landingForRole(role: AuthRole): string {
  return navForConsole(consoleForRole(role))[0].to;
}

/** TPO Head vs Coordinator: only the Head (tpo_admin) sees Overrides. */
export function isHead(role: AuthRole): boolean {
  return role === "tpo_admin" || role === "super_admin";
}

/** SR 48: AI rounds (they spend AI credits) are approved only by the Super Admin — not the TPO Head. */
export function canApproveAiRounds(role: AuthRole | null | undefined): boolean {
  return role === "super_admin";
}

/** Human-readable role labels (mirrors the SOU portal's getRoleLabel). */
const ROLE_LABEL: Record<AuthRole, string> = {
  student: "Student",
  tpo_admin: "TPO Admin",
  tpo_employee: "TPO Staff",
  faculty_coordinator: "Faculty Coordinator",
  recruiter: "Recruiter",
  management: "Management",
  super_admin: "Super Admin",
};

export function roleLabel(role?: AuthRole | null): string {
  return (role && ROLE_LABEL[role]) || "User";
}
