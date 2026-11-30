import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Button } from "../components/ui";
import { Icon, Logo } from "../components/icons";

export default function NotFound() {
  const { isAuthenticated, homePath } = useAuth();

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md text-center">
        <Logo className="mx-auto h-12 w-12" />
        <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.2em] text-brand-600">
          Error 404
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
          This page does not exist
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-500">
          The link may be outdated, or the page may have been moved. Nothing was
          lost — your data is safe.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <Link to={isAuthenticated ? homePath : "/login"}>
            <Button>
              <Icon name="arrowLeft" className="h-4 w-4" />
              {isAuthenticated ? "Back to dashboard" : "Go to sign in"}
            </Button>
          </Link>
          <Button variant="secondary" onClick={() => window.history.back()}>
            <Icon name="refresh" className="h-4 w-4" /> Go back
          </Button>
        </div>
      </div>
    </div>
  );
}
