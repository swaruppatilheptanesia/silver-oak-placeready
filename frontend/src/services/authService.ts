import { apiClient } from "./apiClient";
import { parseApiErrorEnvelope, type ApiErrorDetail } from "@/lib/apiError";

// PlaceReady console auth — same backend contract as the portal (login/refresh/logout/me).
// Student-signup (OTP) lives only in the mobile app, so it's intentionally omitted here.

export interface LoginRequest {
  email: string;
  password: string;
  tenant_slug?: string;
}

export interface AuthPermission {
  id: string;
  module: string;
  can_view: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_delete: boolean;
  can_export: boolean;
  can_approve: boolean;
}

export type AuthRole =
  | "student"
  | "tpo_admin"
  | "tpo_employee"
  | "faculty_coordinator"
  | "recruiter"
  | "management"
  | "super_admin";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: AuthRole;
  phone?: string;
  department?: string;
  designation?: string;
  tenant_id: string;
  last_login_at?: string;
  created_at?: string;
  permissions: AuthPermission[];
  tenant?: { slug: string; name: string; short_name: string; logo_url?: string };
}

export interface LoginResponse {
  token: string;
  refresh_token: string;
  user: AuthUser;
}

export interface RefreshResponse {
  token: string;
  refresh_token: string;
}

export class AuthApiError extends Error {
  status: number;
  code: string;
  details: ApiErrorDetail[];
  constructor(message: string, status: number, code: string, details: ApiErrorDetail[] = []) {
    super(message);
    this.name = "AuthApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function throwAuthApiError(
  res: { data: unknown; error: string | null; status: number },
  fallback: string,
): never {
  const parsed = parseApiErrorEnvelope(res.data, res.error ?? fallback);
  throw new AuthApiError(parsed.message, res.status, parsed.code, parsed.details);
}

class AuthService {
  async login(data: LoginRequest): Promise<LoginResponse> {
    const res = await apiClient.post<LoginResponse>("/auth/login", data);
    if (res.status !== 200 || res.error) throwAuthApiError(res, "Login failed");
    return res.data;
  }

  async logout(refreshToken?: string): Promise<void> {
    await apiClient.post("/auth/logout", refreshToken ? { refresh_token: refreshToken } : {});
  }

  async getMe(): Promise<AuthUser> {
    const res = await apiClient.get<AuthUser>("/auth/me");
    if (res.status !== 200 || res.error) throwAuthApiError(res, "Failed to fetch user");
    return res.data;
  }
}

export const authService = new AuthService();
