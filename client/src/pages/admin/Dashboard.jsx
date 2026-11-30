import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiError, get } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  StatCard,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import { Legend, MeterRow, TrendChart } from "../../components/Charts";
import StatusPill from "../../components/StatusPill";
import {
  formatDate,
  formatDayMonth,
  formatMinutes,
  todayStr,
} from "../../lib/format";

export default function AdminDashboard() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [overview, breakdown] = await Promise.all([
          get("/dashboard"),
          get("/dashboard/departments"),
        ]);
        if (cancelled) return;
        setData(overview);
        setDepartments(breakdown || []);
      } catch (err) {
        if (!cancelled)
          toast.error("Could not load the dashboard", apiError(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Overview"
          subtitle="Loading today's workforce picture…"
        />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="card h-24 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }
  if (!data)
    return (
      <EmptyState
        title="Dashboard unavailable"
        description="Refresh the page to try again."
      />
    );

  const a = data.attendance;
  const pendingTotal = data.pendingLeaves + data.pendingCorrections;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumb={formatDate(data.today, { weekday: "long" })}
        title="Workforce overview"
        subtitle={`Organisation timezone ${data.timezone}. Figures refresh from live attendance records.`}
        actions={
          <>
            <Link to="/admin/roster">
              <Button variant="secondary">
                <Icon name="layers" className="h-4 w-4" /> Rosters
              </Button>
            </Link>
            <Link to="/admin/attendance">
              <Button>
                <Icon name="check" className="h-4 w-4" /> Today&apos;s
                attendance
              </Button>
            </Link>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Active headcount"
          value={data.activeEmployees}
          hint={`${data.departments} departments · ${data.shifts} shifts`}
          tone="brand"
          icon={<Icon name="users" className="h-5 w-5" />}
        />
        <StatCard
          label="Present today"
          value={a.present}
          hint={`${a.attendanceRate}% of ${a.marked} marked · ${a.late} late · ${a.halfDay} half day`}
          tone="emerald"
          icon={<Icon name="check" className="h-5 w-5" />}
        />
        <StatCard
          label="Absent today"
          value={a.absent}
          hint={`${a.leave} on leave · ${a.notStarted} not started`}
          tone="rose"
          icon={<Icon name="warning" className="h-5 w-5" />}
        />
        <StatCard
          label="Awaiting action"
          value={pendingTotal}
          hint={`${data.pendingLeaves} leave (${data.pendingLeaveDays}d) · ${data.pendingCorrections} corrections`}
          tone="amber"
          icon={<Icon name="bell" className="h-5 w-5" />}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <Card>
          <CardHeader
            title="Attendance trend"
            subtitle="Last 14 days, all departments"
            action={<Legend />}
          />
          <div className="card-pad">
            <TrendChart trend={data.trend} />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Today's breakdown"
            subtitle={formatDayMonth(a.date)}
            action={<Badge tone="brand">{a.marked} marked</Badge>}
          />
          <div className="space-y-2.5 card-pad">
            {[
              "PRESENT",
              "LATE",
              "HALF_DAY",
              "ABSENT",
              "LEAVE",
              "WEEKLY_OFF",
              "HOLIDAY",
              "NOT_STARTED",
              "PENDING_CORRECTION",
            ].map((s) => {
              const count = a.tally?.[s] || 0;
              if (!count && !["PRESENT", "ABSENT", "LEAVE"].includes(s))
                return null;
              return (
                <div
                  key={s}
                  className="flex items-center justify-between gap-3"
                >
                  <StatusPill kind="attendance" value={s} />
                  <span className="font-mono text-sm font-semibold text-slate-700">
                    {count}
                  </span>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Department coverage"
            subtitle="Present against active headcount today"
            action={
              <Link
                to="/admin/departments"
                className="text-xs font-semibold text-brand-600 hover:underline"
              >
                Manage
              </Link>
            }
          />
          <div className="card-pad">
            {departments.length ? (
              <div className="space-y-4">
                {departments.map((d) => (
                  <MeterRow
                    key={String(d.id)}
                    label={`${d.name} (${d.code})`}
                    value={d.present}
                    max={d.headcount || 1}
                    tone={
                      d.coverage >= 80
                        ? "emerald"
                        : d.coverage >= 50
                          ? "amber"
                          : "rose"
                    }
                    hint={`${d.present}/${d.headcount} · ${d.coverage}%`}
                  />
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                No departments configured yet.
              </p>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Upcoming holidays"
            subtitle="Next 30 days"
            action={
              <Link
                to="/admin/holidays"
                className="text-xs font-semibold text-brand-600 hover:underline"
              >
                Calendar
              </Link>
            }
          />
          <div className="card-pad">
            {data.upcomingHolidays?.length ? (
              <ul className="divide-y divide-slate-100">
                {data.upcomingHolidays.map((h) => (
                  <li
                    key={`${h.date}-${h.name}`}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">
                        {h.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {formatDate(h.date, { weekday: "short" })}
                      </p>
                    </div>
                    <Badge tone={h.type === "PUBLIC" ? "violet" : "slate"}>
                      {h.type || "PUBLIC"}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500">
                No holidays in the next 30 days.
              </p>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Roster readiness" subtitle="Current week" />
        <div className="grid gap-4 card-pad sm:grid-cols-3">
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Published
            </p>
            <p className="mt-1 text-xl font-bold text-emerald-600">
              {data.rosters.published}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Draft
            </p>
            <p className="mt-1 text-xl font-bold text-amber-600">
              {data.rosters.draft}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Worked today
            </p>
            <p className="mt-1 text-xl font-bold text-slate-800">
              {formatMinutes(a.present * 8 * 60 || 0)}
              <span className="ml-1 text-[10px] font-medium uppercase text-slate-400">
                approx
              </span>
            </p>
          </div>
        </div>
      </Card>

      <p className="text-center text-[11px] text-slate-400">
        Snapshot generated{" "}
        {new Date(data.generatedAt || todayStr()).toLocaleString("en-GB")}
      </p>
    </div>
  );
}
