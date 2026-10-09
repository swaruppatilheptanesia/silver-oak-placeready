import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { authService, type AuthUser, type LoginRequest } from "@/services/authService";
import { tokenManager } from "@/services/apiClient";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (data: LoginRequest) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  // Bootstrap: if a token survived a reload, re-hydrate the user from /auth/me.
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      if (!tokenManager.getAccessToken()) {
        setLoading(false);
        return;
      }
      try {
        const me = await authService.getMe();
        if (!cancelled) setUser(me);
      } catch {
        tokenManager.clear();
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  // The apiClient dispatches this when a refresh ultimately fails.
  useEffect(() => {
    const onExpired = () => {
      tokenManager.clear();
      setUser(null);
    };
    window.addEventListener("auth:session-expired", onExpired);
    return () => window.removeEventListener("auth:session-expired", onExpired);
  }, []);

  async function login(data: LoginRequest): Promise<AuthUser> {
    const res = await authService.login(data);
    tokenManager.setTokens(res.token, res.refresh_token);
    setUser(res.user);
    return res.user;
  }

  async function logout(): Promise<void> {
    try {
      await authService.logout(tokenManager.getRefreshToken() ?? undefined);
    } finally {
      tokenManager.clear();
      setUser(null);
    }
  }

  async function refreshUser(): Promise<void> {
    const me = await authService.getMe();
    setUser(me);
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
