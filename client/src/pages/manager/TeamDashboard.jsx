import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiError, get } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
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
import { formatDate, formatDayMonth } from "../../lib/format";

const ORDER = [
  "PRESENT",
  "LATE",
  "HALF_DAY",
  "ABSENT",
  "LEAVE",
  "WEEKLY_OFF",
  "HOLIDAY",
  "NOT_STARTED",
  "PENDING_CORRECTION",
];

export default function TeamDashboard() {
  const toast = useToast();
  const { user } = useAuth();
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
          toast.error("Could not load your team overview", apiError(err));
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
        <PageHeader title="Team overview" subtitle="Loading your team's day…" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="card h-24 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <EmptyState
        title="Overview unavailable"
        description="Refresh the page to try again."
      />
    );
  }

  const a = data.attendance;
  const queue = data.pendingLeaves + data.pendingCorrections;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumb={formatDate(data.today, { weekday: "long" })}
        title={`Good day, ${user?.employee?.firstName || "manager"}`}
        subtitle="Everything below is scoped to the departments you manage. Your roster access is read-only — ask an administrator to publish changes."
        actions={
          <>
            <Link to="/team/attendance">
              <Button variant="secondary">
                <Icon name="check" className="h-4 w-4" /> Team attendance
              </Button>
            </Link>
            <Link to="/team/leave">
              <Button>
                <Icon name="calendar" className="h-4 w-4" /> Review requests
                {queue ? <Badge tone="white">{queue}</Badge> : null}
              </Button>
            </Link>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Team size"
          value={data.activeEmployees}
          hint={`${data.departments} ${data.departments === 1 ? "department" : "departments"} in scope`}
          tone="brand"
          icon={<Icon name="users" className="h-5 w-5" />}
        />
        <StatCard
          label="Present today"
          value={a.present}
          hint={`${a.attendanceRate}% of ${a.marked} marked · ${a.late} late`}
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
          label="Needs your decision"
          value={queue}
          hint={`${data.pendingLeaves} leave · ${data.pendingCorrections} corrections`}
          tone="amber"
          icon={<Icon name="bell" className="h-5 w-5" />}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <Card>
          <CardHeader
            title="Attendance trend"
            subtitle="Last 14 days across your departments"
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
            {ORDER.map((status) => {
              const count = a.tally?.[status] || 0;
              if (!count && !["PRESENT", "ABSENT", "LEAVE"].includes(status))
                return null;
              return (
                <div
                  key={status}
                  className="flex items-center justify-between gap-3"
                >
                  <StatusPill kind="attendance" value={status} />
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
            title="Coverage by department"
            subtitle="Present against active headcount today"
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
                You are not assigned as manager of any department yet.
              </p>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Your next steps"
            subtitle="Shortcuts to what usually needs attention"
          />
          <div className="divide-y divide-slate-100">
            {[
              {
                to: "/team/leave",
                icon: "calendar",
                label: "Leave queue",
                hint: `${data.pendingLeaves} awaiting your approval`,
                tone: "amber",
              },
              {
                to: "/team/attendance",
                icon: "check",
                label: "Corrections",
                hint: `${data.pendingCorrections} punch corrections pending`,
                tone: "fuchsia",
              },
              {
                to: "/team/roster",
                icon: "layers",
                label: "Team roster",
                hint: `${data.rosters.published} published · ${data.rosters.draft} draft this week`,
                tone: "brand",
              },
            ].map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="flex items-center gap-3 px-5 py-3 transition hover:bg-slate-50"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                  <Icon name={item.icon} className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-slate-800">
                    {item.label}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {item.hint}
                  </span>
                </span>
                <Icon name="chevronRight" className="h-4 w-4 text-slate-300" />
              </Link>
            ))}
          </div>
        </Card>
      </div>

      {data.upcomingHolidays?.length ? (
        <Card>
          <CardHeader title="Upcoming holidays" subtitle="Next 30 days" />
          <div className="flex flex-wrap gap-2 card-pad">
            {data.upcomingHolidays.map((h) => (
              <div
                key={`${h.date}-${h.name}`}
                className="rounded-lg border border-slate-200 px-3 py-2"
              >
                <p className="text-xs font-semibold text-slate-800">{h.name}</p>
                <p className="text-[11px] text-slate-500">
                  {formatDate(h.date, { weekday: "short" })}
                </p>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
