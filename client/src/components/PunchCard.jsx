import { useCallback, useEffect, useState } from "react";
import { apiError, get, post } from "../lib/api";
import { useToast } from "../context/ToastContext";
import { Button, Spinner } from "./ui";
import { Icon } from "./icons";
import { cx, formatMinutes, formatTime, todayStr } from "../lib/format";
import StatusPill from "./StatusPill";

export const PUNCH_EVENT = "rota:punch-updated";

/**
 * Server-authoritative punch card. The client never sends a timestamp — it only asks
 * the API to record "now" and renders whatever comes back.
 */
export default function PunchCard({ compact = false }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(new Date());

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await get("/attendance/today");
        setData(res);
      } catch (err) {
        toast.error("Could not load your punch card", apiError(err));
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    load();
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, [load]);

  const punch = async (kind) => {
    setBusy(true);
    try {
      await post(`/attendance/punch-${kind}`, {});
      toast.success(
        kind === "in" ? "Punched in" : "Punched out",
        kind === "in"
          ? "Your session has started."
          : "Your session has been closed.",
      );
      await load(true);
      window.dispatchEvent(new Event(PUNCH_EVENT));
    } catch (err) {
      toast.error(
        kind === "in" ? "Punch in failed" : "Punch out failed",
        apiError(err),
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="card card-pad flex items-center gap-2 text-sm text-slate-500">
        <Spinner className="h-4 w-4 text-brand-600" /> Loading your shift…
      </div>
    );
  }
  if (!data) return null;

  const { schedule, attendance, hasOpenSession, week } = data;
  const openSession = (attendance.sessions || []).find((s) => !s.closed);
  const elapsed = openSession
    ? Math.max(
        0,
        Math.round(
          (now.getTime() - new Date(openSession.inAt).getTime()) / 60000,
        ),
      )
    : 0;

  const shiftLabel = schedule.shift
    ? `${schedule.shift.code} · ${schedule.shift.name}`
    : schedule.isHoliday
      ? "Holiday"
      : schedule.isWeeklyOff
        ? "Weekly off"
        : schedule.leave
          ? "On leave"
          : "No shift assigned";

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-4 bg-slate-900 px-5 py-4 text-white">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
            Today · {todayStr()}
          </p>
          <p className="mt-1 text-lg font-bold">{shiftLabel}</p>
          <p className="mt-0.5 text-xs text-slate-400">
            {schedule.startAt && schedule.endAt
              ? `${formatTime(schedule.startAt)} – ${formatTime(schedule.endAt)}${schedule.shift?.colour ? "" : ""}`
              : schedule.holidayName ||
                (schedule.leave ? "Approved leave" : "Nothing scheduled")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusPill kind="attendance" value={attendance.status} />
          {hasOpenSession ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300 ring-1 ring-inset ring-emerald-400/30">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
              On the clock
            </span>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 p-5 sm:grid-cols-[1fr_auto] sm:items-center">
        <div className="grid grid-cols-3 gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              First in
            </p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-slate-800">
              {attendance.firstInLabel || "—"}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Last out
            </p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-slate-800">
              {attendance.lastOutLabel || "—"}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              {hasOpenSession ? "Elapsed" : "Worked"}
            </p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-slate-800">
              {formatMinutes(
                hasOpenSession
                  ? elapsed + (attendance.workedMinutes || 0)
                  : attendance.workedMinutes,
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:justify-end">
          <Button
            variant={hasOpenSession ? "secondary" : "success"}
            size={compact ? "md" : "lg"}
            disabled={hasOpenSession}
            loading={busy && !hasOpenSession}
            onClick={() => punch("in")}
          >
            <Icon name="play" className="h-3.5 w-3.5" /> Punch in
          </Button>
          <Button
            variant={hasOpenSession ? "danger" : "secondary"}
            size={compact ? "md" : "lg"}
            disabled={!hasOpenSession}
            loading={busy && hasOpenSession}
            onClick={() => punch("out")}
          >
            <Icon name="stop" className="h-3.5 w-3.5" /> Punch out
          </Button>
        </div>
      </div>

      <div className="border-t border-slate-100 px-5 py-3">
        <div className="flex items-center justify-between">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            This week
          </p>
          {attendance.lateMinutes > 0 ? (
            <p className="text-[11px] font-medium text-amber-600">
              Late by {formatMinutes(attendance.lateMinutes)}
            </p>
          ) : null}
        </div>
        <div className="mt-2 grid grid-cols-7 gap-1.5">
          {week.map((d) => {
            const isToday = d.date === data.workDate;
            return (
              <div
                key={d.date}
                className={cx(
                  "rounded-lg border px-1.5 py-1.5 text-center",
                  isToday
                    ? "border-brand-300 bg-brand-50"
                    : "border-slate-200 bg-white",
                )}
                title={`${d.date}${d.status ? ` · ${d.status}` : ""}`}
              >
                <p className="text-[9px] font-semibold uppercase text-slate-400">
                  {
                    ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][
                      d.dayOfWeek
                    ]
                  }
                </p>
                <p className="text-[11px] font-bold text-slate-700">
                  {Number(d.date.slice(8, 10))}
                </p>
                <span
                  className={cx(
                    "mx-auto mt-1 block h-1.5 w-1.5 rounded-full",
                    !d.status || d.status === "NOT_STARTED"
                      ? "bg-slate-200"
                      : ["PRESENT", "LATE"].includes(d.status)
                        ? "bg-emerald-500"
                        : d.status === "HALF_DAY"
                          ? "bg-orange-400"
                          : d.status === "ABSENT"
                            ? "bg-rose-500"
                            : d.status === "LEAVE"
                              ? "bg-sky-500"
                              : "bg-slate-300",
                  )}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
