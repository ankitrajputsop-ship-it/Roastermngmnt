import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  api,
  apiError,
  get,
  post,
  refreshSession,
  setAccessToken,
  setUnauthorizedHandler,
} from "../lib/api";
import { connectSocket, disconnectSocket } from "../lib/socket";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | authenticated | guest
  const [error, setError] = useState(null);

  const applySession = useCallback((data) => {
    setAccessToken(data?.accessToken);
    setUser(data?.user || null);
    setStatus(data?.user ? "authenticated" : "guest");
    setError(null);
    if (data?.user) connectSocket();
  }, []);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setStatus("guest");
    disconnectSocket();
  }, []);

  // Bootstrap: try to resume the session from the httpOnly refresh cookie.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await refreshSession();
        if (cancelled) return;
        if (data?.user) {
          applySession(data);
        } else {
          clearSession();
        }
      } catch {
        if (!cancelled) clearSession();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applySession, clearSession]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearSession();
    });
  }, [clearSession]);

  const login = useCallback(
    async (email, password) => {
      setError(null);
      try {
        const res = await api.post("/auth/login", { email, password });
        applySession(res.data?.data);
        return res.data?.data;
      } catch (err) {
        const message = apiError(err, "Unable to sign in");
        setError(message);
        throw new Error(message);
      }
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch {
      /* logging out locally still wins */
    }
    clearSession();
  }, [clearSession]);

  const refreshMe = useCallback(async () => {
    try {
      const me = await get("/auth/me");
      setUser((prev) => ({ ...(prev || {}), ...me }));
      return me;
    } catch {
      return null;
    }
  }, []);

  const changePassword = useCallback(
    async (currentPassword, newPassword) => {
      await post("/auth/change-password", { currentPassword, newPassword });
      await refreshMe();
    },
    [refreshMe],
  );

  const hasRole = useCallback(
    (...roles) => Boolean(user && roles.includes(user.role)),
    [user],
  );
  const hasPermission = useCallback(
    (code) =>
      Boolean(
        user?.permissions?.includes("*") || user?.permissions?.includes(code),
      ),
    [user],
  );

  const value = useMemo(
    () => ({
      user,
      status,
      error,
      login,
      logout,
      refreshMe,
      changePassword,
      hasRole,
      hasPermission,
      isAuthenticated: status === "authenticated",
      isLoading: status === "loading",
      homePath:
        user?.role === "ADMIN"
          ? "/admin/dashboard"
          : user?.role === "MANAGER"
            ? "/team/dashboard"
            : "/my/dashboard",
    }),
    [
      user,
      status,
      error,
      login,
      logout,
      refreshMe,
      changePassword,
      hasRole,
      hasPermission,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
