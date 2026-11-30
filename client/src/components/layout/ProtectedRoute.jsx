import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { Spinner } from "../ui";
import { Icon, Logo } from "../icons";

export function SplashScreen({ message = "Preparing your workspace…" }) {
  return (
    <div className="flex h-full min-h-screen flex-col items-center justify-center gap-4 bg-slate-50">
      <Logo className="h-12 w-12" />
      <div className="flex items-center gap-2 text-sm font-medium text-slate-500">
        <Spinner className="h-4 w-4 text-brand-600" />
        {message}
      </div>
    </div>
  );
}

export default function ProtectedRoute({ roles }) {
  const { isLoading, isAuthenticated, user, homePath } = useAuth();
  const location = useLocation();

  if (isLoading) return <SplashScreen />;
  if (!isAuthenticated)
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (roles && !roles.includes(user.role))
    return <Navigate to={homePath} replace />;

  return <Outlet />;
}

export function AccessDenied() {
  const { homePath } = useAuth();
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-card">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
        <Icon name="shield" className="h-6 w-6" />
      </span>
      <h2 className="text-lg font-semibold text-slate-900">
        You don&apos;t have access to this page
      </h2>
      <p className="text-sm text-slate-500">
        Your role does not include this area. Contact an administrator if you
        believe this is a mistake.
      </p>
      <a href={homePath} className="link text-sm">
        Back to your dashboard
      </a>
    </div>
  );
}
