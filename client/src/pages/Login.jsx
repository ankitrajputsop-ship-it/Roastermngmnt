import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Badge, Button, Input } from "../components/ui";
import { Icon, Logo } from "../components/icons";

const DEMO_ACCOUNTS = [
  {
    label: "Administrator",
    email: "sanjay.mehta@example.com",
    password: "Admin@123",
    tone: "brand",
  },
  {
    label: "Manager",
    email: "aarav.sharma@example.com",
    password: "Wms@1234",
    tone: "sky",
  },
  {
    label: "Employee",
    email: "diya.patel@example.com",
    password: "Wms@1234",
    tone: "slate",
  },
];

const HIGHLIGHTS = [
  {
    icon: "layers",
    title: "Rotating shift rosters",
    text: "Draft, validate and publish a week in a few clicks with conflict detection built in.",
  },
  {
    icon: "clock",
    title: "Attendance that adds up",
    text: "Punch in and out, night-shift aware work dates and a transparent status engine.",
  },
  {
    icon: "calendar",
    title: "Two-level leave approvals",
    text: "Manager first, then HR — balances reserved at request time and committed on approval.",
  },
];

export default function Login() {
  const { login, isAuthenticated, homePath } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (isAuthenticated)
    return <Navigate to={location.state?.from || homePath} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate(location.state?.from || homePath, { replace: true });
    } catch (err) {
      setError(err.message || "Unable to sign in");
    } finally {
      setSubmitting(false);
    }
  };

  const useDemo = (account) => {
    setEmail(account.email);
    setPassword(account.password);
    setError("");
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      {/* Brand panel */}
      <div className="relative hidden overflow-hidden bg-slate-900 px-12 py-12 lg:flex lg:flex-col lg:justify-between">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.16]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 20% 15%, #6366f1 0, transparent 45%), radial-gradient(circle at 85% 80%, #0ea5e9 0, transparent 45%)",
          }}
        />
        <div className="relative">
          <div className="flex items-center gap-3">
            <Logo className="h-11 w-11" />
            <div>
              <p className="text-lg font-bold text-white">Rota</p>
              <p className="text-xs uppercase tracking-[0.2em] text-slate-400">
                Workforce operations
              </p>
            </div>
          </div>

          <h1 className="mt-14 max-w-lg text-4xl font-extrabold leading-tight tracking-tight text-white">
            Every shift, punch and leave request in one accountable system.
          </h1>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-slate-400">
            Built for departments that run around the clock.
            Server-authoritative timestamps, versioned rosters and an audit
            trail for every decision.
          </p>

          <ul className="mt-10 space-y-4">
            {HIGHLIGHTS.map((h) => (
              <li key={h.title} className="flex gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-brand-200">
                  <Icon name={h.icon} className="h-[18px] w-[18px]" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">{h.title}</p>
                  <p className="mt-0.5 max-w-sm text-xs leading-relaxed text-slate-400">
                    {h.text}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative flex items-center gap-2 text-[11px] uppercase tracking-widest text-slate-500">
          <Icon name="shield" className="h-3.5 w-3.5" />
          Role-based access · Audit logged · Server time only
        </div>
      </div>

      {/* Form panel */}
      <div className="flex items-center justify-center bg-slate-50 px-5 py-10 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <Logo className="h-10 w-10" />
            <div>
              <p className="text-base font-bold text-slate-900">Rota</p>
              <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">
                Workforce operations
              </p>
            </div>
          </div>

          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Sign in
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Use your work email and password to continue.
          </p>

          <form onSubmit={submit} className="mt-7 space-y-4">
            <div>
              <label htmlFor="email" className="label">
                Work email
              </label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div>
              <label htmlFor="password" className="label">
                Password
              </label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-11"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 transition hover:text-slate-600"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  <Icon name="eye" className="h-4 w-4" />
                </button>
              </div>
            </div>

            {error ? (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                <Icon name="warning" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {error}
              </div>
            ) : null}

            <Button
              type="submit"
              size="lg"
              loading={submitting}
              className="w-full"
            >
              Sign in to Rota
            </Button>
          </form>

          <div className="mt-8 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Demo accounts
              </p>
              <Badge tone="amber">seeded</Badge>
            </div>
            <div className="mt-3 space-y-2">
              {DEMO_ACCOUNTS.map((a) => (
                <button
                  key={a.email}
                  type="button"
                  onClick={() => useDemo(a)}
                  className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-left transition hover:border-brand-300 hover:bg-brand-50/50"
                >
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-slate-800">
                      {a.label}
                    </span>
                    <span className="block truncate text-[11px] text-slate-500">
                      {a.email}
                    </span>
                  </span>
                  <Icon
                    name="arrowRight"
                    className="h-4 w-4 shrink-0 text-slate-400"
                  />
                </button>
              ))}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
              Run{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] text-slate-600">
                npm run seed
              </code>{" "}
              first if these accounts do not exist yet.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
