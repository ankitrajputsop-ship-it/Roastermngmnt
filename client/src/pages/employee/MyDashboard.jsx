import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiError, get } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  ProgressBar,
  StatCard,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import PunchCard, { PUNCH_EVENT } from "../../components/PunchCard";
import StatusPill from "../../components/StatusPill";
import {
  cx,
  DOW,
  formatDate,
  formatHours,
  formatMinutes,
  MONTHS,
  relativeTime,
  todayStr,
  titleCase,
} from "../../lib/format";

export default function MyDashboard() {
  const toast = useToast();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [week, setWeek] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [dash, myWeek] = await Promise.all([
        get("/dashboard"),
        get("/rosters/my-week", { weekStart: undefined }),
      ]);
      setData(dash);
      setWeek(myWeek);
    } catch (err) {
      toast.error("Could not load your dashboard", apiError(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const onPunch = () => load();
    window.addEventListener(PUNCH_EVENT, onPunch);
    return () => window.removeEventListener(PUNCH_EVENT, onPunch);
  }, [load]);

  const today = todayStr();
  const monthLabel = data
    ? `${MONTHS[Number(data.month.slice(5, 7)) - 1]} ${data.month.slice(0, 4)}`
    : "";

  const totalAvailable = (data?.balances || []).reduce(
    (sum, b) => sum + (b.available || 0),
    0,
  );
  const todaysShift = (week?.days || []).find((d) => d.date === today);

  const nextDays = (week?.days || [])
    .filter((d) => d.date >= today)
    .slice(0, 4);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumb={formatDate(today, { weekday: "long" })}
        title={`Hello${user?.employee?.firstName ? `, ${user.employee.firstName}` : ""}`}
        subtitle="Your punch card, this month's attendance and what is coming up on the roster."
        actions={
          <>
            <Link to="/my/leave">
              <Button variant="secondary">
                <Icon name="calendar" className="h-4 w-4" /> Apply for leave
              </Button>
            </Link>
            <Link to="/my/attendance">
              <Button>
                <Icon name="clock" className="h-4 w-4" /> My attendance
              </Button>
            </Link>
          </>
        }
      />

      <PunchCard />

      {todaysShift?.isHoliday ? (
        <Alert
          tone="emerald"
          title={`Holiday today — ${todaysShift.holidayName}`}
        >
          Enjoy the break. Punches are optional, and any work you do is recorded
          as off-day work.
        </Alert>
      ) : null}

      {loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="card h-24 animate-pulse" />
          ))}
        </div>
      ) : data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Days present"
              value={data.attendance.present}
              hint={`${monthLabel} · ${data.daysLeftInMonth} days left`}
              tone="emerald"
              icon={<Icon name="check" className="h-5 w-5" />}
            />
            <StatCard
              label="Hours worked"
              value={formatHours(data.attendance.workedMinutes)}
              hint={`${formatMinutes(data.attendance.workedMinutes)} this month`}
              tone="brand"
              icon={<Icon name="clock" className="h-5 w-5" />}
            />
            <StatCard
              label="Leave available"
              value={`${totalAvailable} day${totalAvailable === 1 ? "" : "s"}`}
              hint={`Across ${(data.balances || []).length} leave type(s)`}
              tone="sky"
              icon={<Icon name="calendar" className="h-5 w-5" />}
            />
            <StatCard
              label="Late days"
              value={data.attendance.counts?.LATE || 0}
              hint={`${data.attendance.counts?.ABSENT || 0} absent · ${data.attendance.counts?.LEAVE || 0} on leave`}
              tone={data.attendance.counts?.LATE ? "amber" : "slate"}
              icon={<Icon name="warning" className="h-5 w-5" />}
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
            <Card>
              <CardHeader
                title="The week ahead"
                subtitle={
                  week
                    ? `${formatDate(week.weekStart)} – ${formatDate(week.weekEnd)}`
                    : "Your roster"
                }
                action={
                  <Link
                    to="/my/roster"
                    className="text-xs font-semibold text-brand-600 hover:underline"
                  >
                    Full week
                  </Link>
                }
              />
              <div className="divide-y divide-slate-100">
                {nextDays.length ? (
                  nextDays.map((d) => (
                    <div
                      key={d.date}
                      className="flex items-center gap-3 px-5 py-3"
                    >
                      <div className="w-14 shrink-0 text-center">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                          {DOW[new Date(`${d.date}T00:00:00`).getDay()]}
                        </p>
                        <p className="text-sm font-bold text-slate-800">
                          {Number(d.date.slice(8, 10))}
                        </p>
                      </div>
                      <div className="min-w-0 flex-1">
                        {d.isHoliday ? (
                          <p className="text-sm font-semibold text-violet-700">
                            {d.holidayName || "Holiday"}
                          </p>
                        ) : d.type === "SHIFT" && d.shift ? (
                          <>
                            <p className="text-sm font-semibold text-slate-800">
                              {d.shift.name} · {d.shift.code}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {d.shift.startTime} – {d.shift.endTime}
                            </p>
                          </>
                        ) : d.type === "OFF" ? (
                          <p className="text-sm font-semibold text-slate-600">
                            Weekly off
                          </p>
                        ) : (
                          <p className="text-sm font-semibold text-slate-500">
                            Not published yet
                          </p>
                        )}
                      </div>
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor:
                            d.shift?.colour ||
                            (d.type === "OFF"
                              ? "#cbd5e1"
                              : d.isHoliday
                                ? "#a78bfa"
                                : "#e2e8f0"),
                        }}
                      />
                    </div>
                  ))
                ) : (
                  <p className="px-5 py-6 text-xs text-slate-500">
                    No published roster for the coming days yet.
                    {data.roster
                      ? ` Your department roster is currently ${data.roster.status.toLowerCase()}.`
                      : ""}
                  </p>
                )}
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Leave balances"
                subtitle={monthLabel}
                action={
                  <Link
                    to="/my/leave"
                    className="text-xs font-semibold text-brand-600 hover:underline"
                  >
                    Manage
                  </Link>
                }
              />
              <div className="space-y-4 card-pad">
                {(data.balances || []).length ? (
                  data.balances.map((b) => {
                    const total =
                      (b.allocated || 0) +
                      (b.carriedForward || 0) +
                      (b.adjusted || 0);
                    const used = (b.used || 0) + (b.pending || 0);
                    return (
                      <div key={b.id}>
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-sm font-medium text-slate-700">
                            {b.leaveType?.name}
                          </p>
                          <p className="font-mono text-xs font-semibold text-slate-700">
                            {b.available} / {total}
                            {b.pending ? (
                              <span className="ml-1 text-amber-600">
                                ({b.pending} pending)
                              </span>
                            ) : null}
                          </p>
                        </div>
                        <ProgressBar
                          className="mt-1.5"
                          value={total ? Math.round((used / total) * 100) : 0}
                          tone={
                            b.available <= 0
                              ? "rose"
                              : b.available <= 2
                                ? "amber"
                                : "emerald"
                          }
                        />
                      </div>
                    );
                  })
                ) : (
                  <p className="text-xs text-slate-500">
                    No balance-tracked leave types are assigned to you.
                  </p>
                )}
              </div>
            </Card>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader
                title="Upcoming holidays"
                subtitle="Next few holidays in your calendar"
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
                        <Badge tone="violet">
                          {h.date === today
                            ? "Today"
                            : formatDate(h.date, { month: "short" })}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-slate-500">
                    No holidays coming up.
                  </p>
                )}
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Recent activity"
                subtitle="Your latest account events"
              />
              <div className="card-pad">
                {data.recentActivity?.length ? (
                  <ol className="space-y-3">
                    {data.recentActivity.map((a) => (
                      <li key={a._id} className="flex items-start gap-2.5">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-700">
                            {titleCase(a.action)}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {titleCase(a.entityType)} · {relativeTime(a.at)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-xs text-slate-500">
                    Nothing recorded yet.
                  </p>
                )}
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader title="This month at a glance" subtitle={monthLabel} />
            <div className="grid gap-2 card-pad sm:grid-cols-3 xl:grid-cols-6">
              {Object.entries(data.attendance.counts || {}).map(
                ([status, count]) => (
                  <div
                    key={status}
                    className={cx(
                      "rounded-lg border p-3",
                      count
                        ? "border-slate-200 bg-white"
                        : "border-dashed border-slate-200 bg-slate-50/60",
                    )}
                  >
                    <StatusPill kind="attendance" value={status} />
                    <p className="mt-2 text-lg font-bold text-slate-800">
                      {count}
                    </p>
                  </div>
                ),
              )}
            </div>
          </Card>
        </>
      ) : (
        <EmptyState
          title="Dashboard unavailable"
          description="Refresh the page to try again."
        />
      )}
    </div>
  );
}
