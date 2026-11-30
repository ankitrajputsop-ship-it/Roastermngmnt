import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { cx, initials, ROLE_META } from "../../lib/format";
import { Badge, Button } from "../ui";
import { Icon, Logo } from "../icons";
import NotificationBell from "./NotificationBell";

const NAV = {
  ADMIN: [
    {
      title: "Workspace",
      items: [
        { to: "/admin/dashboard", label: "Overview", icon: "grid" },
        { to: "/admin/employees", label: "Employees", icon: "users" },
        { to: "/admin/departments", label: "Departments", icon: "briefcase" },
        { to: "/admin/shifts", label: "Shifts", icon: "clock" },
        { to: "/admin/roster", label: "Roster", icon: "layers" },
      ],
    },
    {
      title: "Operations",
      items: [
        { to: "/admin/attendance", label: "Attendance", icon: "check" },
        { to: "/admin/leave", label: "Leave", icon: "calendar" },
        { to: "/admin/holidays", label: "Holidays", icon: "sun" },
        { to: "/admin/reports", label: "Reports", icon: "chart" },
      ],
    },
    {
      title: "Governance",
      items: [
        { to: "/admin/audit", label: "Audit log", icon: "shield" },
        { to: "/admin/settings", label: "Settings", icon: "settings" },
      ],
    },
  ],
  MANAGER: [
    {
      title: "My team",
      items: [
        { to: "/team/dashboard", label: "Team overview", icon: "grid" },
        { to: "/team/members", label: "Members", icon: "users" },
        { to: "/team/roster", label: "Roster", icon: "layers" },
        { to: "/team/attendance", label: "Attendance", icon: "check" },
        { to: "/team/leave", label: "Leave requests", icon: "calendar" },
      ],
    },
    {
      title: "My space",
      items: [
        { to: "/my/dashboard", label: "Today", icon: "spark" },
        { to: "/my/roster", label: "My roster", icon: "layers" },
        { to: "/my/attendance", label: "My attendance", icon: "clock" },
        { to: "/my/leave", label: "My leave", icon: "calendar" },
      ],
    },
    {
      title: "Insights",
      items: [{ to: "/admin/reports", label: "Reports", icon: "chart" }],
    },
  ],
  EMPLOYEE: [
    {
      title: "My workspace",
      items: [
        { to: "/my/dashboard", label: "Today", icon: "spark" },
        { to: "/my/roster", label: "My roster", icon: "layers" },
        { to: "/my/attendance", label: "My attendance", icon: "clock" },
        { to: "/my/leave", label: "My leave", icon: "calendar" },
        { to: "/my/profile", label: "Profile", icon: "user" },
      ],
    },
  ],
};

const TITLES = [
  [/^\/admin\/dashboard/, "Overview"],
  [/^\/admin\/employees\//, "Employee profile"],
  [/^\/admin\/employees/, "Employees"],
  [/^\/admin\/departments/, "Departments"],
  [/^\/admin\/shifts/, "Shifts"],
  [/^\/admin\/roster/, "Roster"],
  [/^\/admin\/attendance/, "Attendance"],
  [/^\/admin\/leave/, "Leave management"],
  [/^\/admin\/holidays/, "Holidays"],
  [/^\/admin\/reports/, "Reports"],
  [/^\/admin\/audit/, "Audit log"],
  [/^\/admin\/settings/, "Settings"],
  [/^\/team\/dashboard/, "Team overview"],
  [/^\/team\/members/, "Team members"],
  [/^\/team\/roster/, "Team roster"],
  [/^\/team\/attendance/, "Team attendance"],
  [/^\/team\/leave/, "Leave requests"],
  [/^\/my\/dashboard/, "Today"],
  [/^\/my\/roster/, "My roster"],
  [/^\/my\/attendance/, "My attendance"],
  [/^\/my\/leave/, "My leave"],
  [/^\/my\/profile/, "My profile"],
  [/^\/notifications/, "Notifications"],
];

function pageTitle(pathname) {
  const found = TITLES.find(([re]) => re.test(pathname));
  return found ? found[1] : "Workspace";
}

export default function AppShell() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const sections = useMemo(() => NAV[user?.role] || [], [user?.role]);
  const title = pageTitle(location.pathname);

  useEffect(() => {
    setMobileOpen(false);
    setMenuOpen(false);
  }, [location.pathname]);

  const roleMeta = ROLE_META[user?.role] || ROLE_META.EMPLOYEE;
  const fullName = user?.employee?.fullName || user?.email || "Account";

  const sidebar = (
    <div className="flex h-full flex-col bg-slate-900 text-slate-300">
      <div className="flex items-center gap-2.5 px-5 py-4">
        <Logo className="h-9 w-9" />
        <div className="min-w-0">
          <p className="text-sm font-bold leading-tight text-white">Rota</p>
          <p className="truncate text-[10px] uppercase tracking-widest text-slate-400">
            Shift · Attendance · Leave
          </p>
        </div>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-4">
        {sections.map((section) => (
          <div key={section.title}>
            <p className="mb-1.5 px-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              {section.title}
            </p>
            <ul className="space-y-0.5">
              {section.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    className={({ isActive }) =>
                      cx(
                        "group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition",
                        isActive
                          ? "bg-brand-600/90 text-white shadow-sm"
                          : "text-slate-400 hover:bg-white/5 hover:text-white",
                      )
                    }
                  >
                    <Icon name={item.icon} className="h-[17px] w-[17px]" />
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-3">
        <div className="flex items-center gap-2.5 rounded-lg px-2 py-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-xs font-bold text-white">
            {initials(user?.employee?.firstName, user?.employee?.lastName)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-white">
              {fullName}
            </p>
            <p className="truncate text-[10px] text-slate-400">
              {roleMeta.label}
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
            aria-label="Sign out"
            title="Sign out"
          >
            <Icon name="logout" className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-screen bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="hidden w-60 shrink-0 lg:block">{sidebar}</aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-[60] flex lg:hidden">
          <div
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
            role="presentation"
          />
          <div className="relative z-10 h-full w-64 animate-slide-in">
            {sidebar}
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/85 px-4 backdrop-blur">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="focus-ring rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
            aria-label="Open navigation"
          >
            <Icon name="menu" className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-800">
              {title}
            </p>
            <p className="hidden truncate text-[11px] text-slate-400 sm:block">
              {user?.employee?.department?.name || "Organisation"} ·{" "}
              {roleMeta.label}
            </p>
          </div>

          <Badge tone={roleMeta.tone} dot className="hidden sm:inline-flex">
            {roleMeta.label}
          </Badge>

          <NotificationBell />

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="focus-ring flex items-center gap-2 rounded-lg px-1 py-1 transition hover:bg-slate-100"
              aria-label="Account menu"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">
                {initials(user?.employee?.firstName, user?.employee?.lastName)}
              </span>
              <Icon
                name="chevronDown"
                className="hidden h-3.5 w-3.5 text-slate-400 sm:block"
              />
            </button>
            {menuOpen ? (
              <div className="absolute right-0 z-50 mt-2 w-56 animate-fade-in overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                <div className="border-b border-slate-100 px-4 py-3">
                  <p className="truncate text-sm font-semibold text-slate-800">
                    {fullName}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {user?.employee?.employeeCode || user?.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate("/my/profile")}
                  className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-slate-600 hover:bg-slate-50"
                >
                  <Icon name="user" className="h-4 w-4" /> My profile
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/notifications")}
                  className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-slate-600 hover:bg-slate-50"
                >
                  <Icon name="bell" className="h-4 w-4" /> Notifications
                </button>
                <div className="border-t border-slate-100 p-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start text-rose-600 hover:bg-rose-50"
                    onClick={logout}
                  >
                    <Icon name="logout" className="h-4 w-4" /> Sign out
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </header>

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-[1400px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
