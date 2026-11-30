import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { apiError, get } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  LoadingBlock,
  PageHeader,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import StatusPill from "../../components/StatusPill";
import { cx, formatDate, formatRange } from "../../lib/format";

const TYPE_LABEL = { SHIFT: "Shift", OFF: "Weekly off", HOLIDAY: "Holiday" };

export default function TeamRosterView() {
  const { id } = useParams();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get(`/rosters/${id}/matrix`);
      setData(res);
    } catch (err) {
      toast.error("Could not load this roster", apiError(err));
      setData(null);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const shiftMap = useMemo(
    () => new Map((data?.shifts || []).map((s) => [String(s.id), s])),
    [data],
  );

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <PageHeader title="Team roster" subtitle="Loading the week grid…" />
        <LoadingBlock rows={6} />
      </div>
    );
  }
  if (!data) {
    return (
      <EmptyState
        title="Roster unavailable"
        description="It may have been removed, or it belongs to a department outside your scope."
        action={
          <Link to="/team/roster">
            <Button variant="secondary">
              <Icon name="arrowLeft" className="h-4 w-4" /> Back to rosters
            </Button>
          </Link>
        }
      />
    );
  }

  const { roster, days, shifts, employees } = data;
  const summary = data.summary || { errors: 0, warnings: 0, issues: [] };

  return (
    <div className="space-y-5">
      <div className="text-xs">
        <Link
          to="/team/roster"
          className="inline-flex items-center gap-1.5 font-medium text-brand-600 hover:underline"
        >
          <Icon name="arrowLeft" className="h-3.5 w-3.5" /> All rosters
        </Link>
        <span className="mx-2 text-slate-300">/</span>
        <span className="text-slate-700">{roster.department?.name}</span>
      </div>

      <PageHeader
        breadcrumb={formatRange(roster.weekStart, roster.weekEnd)}
        title={`${roster.department?.name} roster`}
        subtitle={`Version ${roster.version} · ${roster.isoWeek || ""}. This view is read-only.`}
        actions={
          <>
            <StatusPill kind="roster" value={roster.status} />
            <Button variant="secondary" onClick={load}>
              <Icon name="refresh" className="h-4 w-4" /> Refresh
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {shifts.map((s) => (
            <span
              key={s.id}
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 ring-1 ring-inset ring-slate-200"
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: s.colour || "#6366f1" }}
              />
              {s.code} · {s.startTime}–{s.endTime}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 ring-1 ring-inset ring-slate-200">
            <span className="h-2 w-2 rounded-full bg-slate-300" /> Off
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 ring-1 ring-inset ring-slate-200">
            <span className="h-2 w-2 rounded-full bg-violet-400" /> Holiday
          </span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Badge tone={summary.errors ? "rose" : "emerald"}>
            {summary.errors} error(s)
          </Badge>
          <Badge tone={summary.warnings ? "amber" : "slate"}>
            {summary.warnings} warning(s)
          </Badge>
        </div>
      </div>

      {roster.status !== "PUBLISHED" ? (
        <Alert tone="amber" title="This roster is not published">
          Draft rosters are still being prepared. Only published rosters are
          shared with employees and used by the attendance engine.
        </Alert>
      ) : null}

      {summary.errors ? (
        <Alert tone="rose" title={`${summary.errors} blocking conflict(s)`}>
          <ul className="mt-1 list-inside list-disc space-y-0.5">
            {(summary.issues || [])
              .filter((i) => i.severity === "ERROR")
              .slice(0, 5)
              .map((i, idx) => (
                <li key={idx}>{i.message}</li>
              ))}
          </ul>
        </Alert>
      ) : null}

      {!employees.length ? (
        <EmptyState
          title="No assignments"
          description="This roster has no employees yet."
        />
      ) : (
        <div className="table-shell">
          <table className="min-w-full border-separate border-spacing-0">
            <thead>
              <tr>
                <th className="sticky left-0 z-20 min-w-[13rem] border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Employee
                </th>
                {days.map((d) => (
                  <th
                    key={d.date}
                    className={cx(
                      "min-w-[4.5rem] border-b border-l border-slate-200 px-2 py-2 text-center text-[11px] font-semibold uppercase tracking-wide",
                      d.isHoliday
                        ? "bg-violet-50 text-violet-700"
                        : d.isWeekend
                          ? "bg-slate-100 text-slate-500"
                          : "bg-slate-50 text-slate-500",
                    )}
                  >
                    <span className="block">{d.label}</span>
                    <span className="block text-[10px] font-normal text-slate-400">
                      {formatDate(d.date, { day: "2-digit", month: "short" })}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {employees.map((emp) => (
                <tr key={emp.id} className="group">
                  <td className="sticky left-0 z-10 border-b border-slate-100 bg-white px-4 py-2 group-hover:bg-slate-50/80">
                    <p className="truncate text-sm font-semibold text-slate-800">
                      {emp.name}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">
                      {emp.employeeCode} · {emp.designation}
                    </p>
                  </td>
                  {days.map((d) => {
                    const cell = emp.cells[d.date] || {};
                    const shift = cell.shiftId
                      ? shiftMap.get(String(cell.shiftId))
                      : null;
                    const conflicts = cell.conflicts || [];
                    const hasError = conflicts.some(
                      (c) => c.severity === "ERROR",
                    );

                    let label = "—";
                    let style = {};
                    if (cell.type === "SHIFT" && shift) {
                      label = shift.code;
                      style = {
                        backgroundColor: `${shift.colour || "#6366f1"}14`,
                        color: shift.colour || "#4f46e5",
                      };
                    } else if (cell.type === "OFF") {
                      label = "OFF";
                      style = { backgroundColor: "#f1f5f9", color: "#64748b" };
                    } else if (cell.type === "HOLIDAY") {
                      label = "HOL";
                      style = { backgroundColor: "#f5f3ff", color: "#7c3aed" };
                    }

                    return (
                      <td
                        key={d.date}
                        className="border-b border-l border-slate-100 p-1 align-middle"
                      >
                        <div
                          className={cx(
                            "relative flex h-10 w-full items-center justify-center rounded-md text-xs font-bold",
                            hasError && "ring-2 ring-rose-400",
                          )}
                          style={style}
                          title={
                            hasError
                              ? conflicts.map((c) => c.message).join(" · ")
                              : `${TYPE_LABEL[cell.type] || "Unassigned"}${shift ? ` · ${shift.name}` : ""}`
                          }
                        >
                          {label}
                          {conflicts.length && !hasError ? (
                            <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-400" />
                          ) : null}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-[11px] text-slate-500">
        Need a change? Ask an administrator — managers have read-only access to
        rosters by design.
      </p>
    </div>
  );
}
