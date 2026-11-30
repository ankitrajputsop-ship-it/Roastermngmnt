import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { apiCode, apiError, get, patch, post } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
  Textarea,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import StatusPill from "../../components/StatusPill";
import { cx, formatDate, formatRange } from "../../lib/format";

const TYPE_LABEL = { SHIFT: "Shift", OFF: "Weekly off", HOLIDAY: "Holiday" };

export default function RosterEditor() {
  const { id } = useParams();
  const toast = useToast();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState({});
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [versions, setVersions] = useState(null);

  const [cell, setCell] = useState(null); // { employee, date, type, shiftId }
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishNotes, setPublishNotes] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get(`/rosters/${id}/matrix`);
      setData(res);
      setPending({});
    } catch (err) {
      toast.error("Could not load the roster", apiError(err));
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
  const pendingCount = Object.keys(pending).length;
  const isDraft = data?.roster?.status === "DRAFT";

  const cellKey = (employeeId, date) => `${employeeId}|${date}`;

  const openCell = (employee, date) => {
    const current =
      pending[cellKey(employee.id, date)] || employee.cells[date] || {};
    setCell({
      employee,
      date,
      type: current.type || "SHIFT",
      shiftId:
        current.shiftId ||
        data.shifts.find((s) => s.status === "ACTIVE")?.id ||
        "",
    });
  };

  const applyCell = () => {
    if (!cell) return;
    if (cell.type === "SHIFT" && !cell.shiftId) {
      toast.warning("Pick a shift for this cell");
      return;
    }
    setPending((prev) => ({
      ...prev,
      [cellKey(cell.employee.id, cell.date)]: {
        employeeId: cell.employee.id,
        date: cell.date,
        type: cell.type,
        shiftId: cell.type === "SHIFT" ? cell.shiftId : null,
      },
    }));
    setCell(null);
  };

  const save = async () => {
    if (!pendingCount) return;
    setSaving(true);
    try {
      const res = await patch(`/rosters/${id}/cells`, {
        version: data.roster.version,
        cells: Object.values(pending),
      });
      toast.success(
        "Draft saved",
        `Version ${res.roster.version} · ${res.errors} error(s), ${res.warnings} warning(s)`,
      );
      await load();
    } catch (err) {
      if (apiCode(err) === "STALE_ROSTER") {
        toast.error(
          "This roster changed",
          "Reloading the latest version — re-apply your edits.",
        );
        await load();
      } else {
        toast.error("Could not save cells", apiError(err));
      }
    } finally {
      setSaving(false);
    }
  };

  const validate = async () => {
    setChecking(true);
    try {
      const res = await post(`/rosters/${id}/validate`, {});
      setVersions(res);
      if (res.canPublish) {
        toast.success(
          "Validation passed",
          `${res.warnings.length} warning(s), no blocking conflicts.`,
        );
      } else {
        toast.warning(
          "Blocking conflicts found",
          `${res.errors.length} error(s) to resolve before publishing.`,
        );
      }
    } catch (err) {
      toast.error("Validation failed", apiError(err));
    } finally {
      setChecking(false);
    }
  };

  const publish = async () => {
    setPublishing(true);
    try {
      let version = data.roster.version;
      if (pendingCount) {
        const saved = await patch(`/rosters/${id}/cells`, {
          version,
          cells: Object.values(pending),
        });
        version = saved.roster.version;
      }
      const res = await post(`/rosters/${id}/publish`, {
        version,
        notes: publishNotes || undefined,
      });
      toast.success(
        "Roster published",
        `Version ${res.publishedVersion} is now live for the team.`,
      );
      setPublishOpen(false);
      setPublishNotes("");
      await load();
    } catch (err) {
      if (apiCode(err) === "ROSTER_HAS_ERRORS") {
        toast.error("Publish blocked", apiError(err));
        setPublishOpen(false);
        validate();
      } else if (apiCode(err) === "STALE_ROSTER") {
        toast.error(
          "Version changed",
          "Reloaded the roster. Review it and publish again.",
        );
        setPublishOpen(false);
        await load();
      } else {
        toast.error("Could not publish", apiError(err));
      }
    } finally {
      setPublishing(false);
    }
  };

  const archive = async () => {
    try {
      await post(`/rosters/${id}/archive`, {});
      toast.success("Roster archived");
      setArchiveOpen(false);
      await load();
    } catch (err) {
      toast.error("Could not archive", apiError(err));
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <PageHeader title="Roster" />
        <LoadingBlock rows={6} />
      </div>
    );
  }
  if (!data)
    return (
      <EmptyState
        title="Roster not found"
        description="It may have been archived or removed."
      />
    );

  const { roster, days, shifts, employees, summary } = data;
  const editable = isDraft;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
        <Link to="/admin/roster" className="hover:text-brand-600">
          Roster
        </Link>
        <Icon name="chevronRight" className="h-3 w-3" />
        <span className="text-slate-700">{roster.department?.name}</span>
      </div>

      <PageHeader
        breadcrumb={formatRange(roster.weekStart, roster.weekEnd)}
        title={`${roster.department?.name} roster`}
        subtitle={`Version ${roster.version} · ${roster.isoWeek || ""}. ${editable ? "Draft — click any cell to change it." : "Published rosters are read-only."}`}
        actions={
          <>
            <StatusPill kind="roster" value={roster.status} />
            <Button variant="secondary" onClick={validate} loading={checking}>
              <Icon name="shield" className="h-4 w-4" /> Validate
            </Button>
            {editable ? (
              <>
                <Button
                  variant="secondary"
                  onClick={save}
                  loading={saving}
                  disabled={!pendingCount}
                >
                  Save {pendingCount ? `(${pendingCount})` : ""}
                </Button>
                <Button onClick={() => setPublishOpen(true)}>
                  <Icon name="send" className="h-4 w-4" /> Publish
                </Button>
              </>
            ) : null}
            {roster.status !== "ARCHIVED" ? (
              <Button
                variant="ghost"
                className="text-slate-500"
                onClick={() => setArchiveOpen(true)}
              >
                Archive
              </Button>
            ) : null}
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
        <div className="ml-auto flex items-center gap-2 text-[11px] font-medium">
          <Badge tone={summary.errors ? "rose" : "emerald"}>
            {summary.errors} error(s)
          </Badge>
          <Badge tone={summary.warnings ? "amber" : "slate"}>
            {summary.warnings} warning(s)
          </Badge>
          {pendingCount ? (
            <Badge tone="brand">{pendingCount} unsaved</Badge>
          ) : null}
        </div>
      </div>

      {summary.errors ? (
        <Alert tone="rose" title={`${summary.errors} blocking conflict(s)`}>
          <ul className="mt-1 list-inside list-disc space-y-0.5">
            {summary.issues
              .filter((i) => i.severity === "ERROR")
              .slice(0, 6)
              .map((i, idx) => (
                <li key={idx}>{i.message}</li>
              ))}
          </ul>
        </Alert>
      ) : null}

      {summary.warnings ? (
        <Alert tone="amber" title={`${summary.warnings} warning(s)`}>
          <ul className="mt-1 list-inside list-disc space-y-0.5">
            {summary.issues
              .filter((i) => i.severity === "WARNING")
              .slice(0, 4)
              .map((i, idx) => (
                <li key={idx}>{i.message}</li>
              ))}
          </ul>
        </Alert>
      ) : null}

      {versions ? (
        <Alert
          tone={versions.canPublish ? "emerald" : "rose"}
          title={
            versions.canPublish ? "Ready to publish" : "Not ready to publish"
          }
        >
          {versions.errors.length} error(s) · {versions.warnings.length}{" "}
          warning(s) at the latest validation.
          <Button
            size="xs"
            variant="ghost"
            className="ml-2"
            onClick={() => setVersions(null)}
          >
            Dismiss
          </Button>
        </Alert>
      ) : null}

      {!employees.length ? (
        <EmptyState
          title="No employees in this department"
          description="Add employees before generating a roster."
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
                    const changed = pending[cellKey(emp.id, d.date)];
                    const value = changed || emp.cells[d.date] || {};
                    const shift = value.shiftId
                      ? shiftMap.get(String(value.shiftId))
                      : null;
                    const conflicts = (emp.cells[d.date]?.conflicts || [])
                      .length;
                    const hasError = (emp.cells[d.date]?.conflicts || []).some(
                      (c) => c.severity === "ERROR",
                    );

                    let label = "—";
                    let style = {};
                    if (value.type === "SHIFT" && shift) {
                      label = shift.code;
                      style = {
                        backgroundColor: `${shift.colour || "#6366f1"}14`,
                        color: shift.colour || "#4f46e5",
                      };
                    } else if (value.type === "OFF") {
                      label = "OFF";
                      style = { backgroundColor: "#f1f5f9", color: "#64748b" };
                    } else if (value.type === "HOLIDAY") {
                      label = "HOL";
                      style = { backgroundColor: "#f5f3ff", color: "#7c3aed" };
                    }

                    return (
                      <td
                        key={d.date}
                        className="border-b border-l border-slate-100 p-1 align-middle"
                      >
                        <button
                          type="button"
                          disabled={!editable}
                          onClick={() => openCell(emp, d.date)}
                          className={cx(
                            "relative flex h-10 w-full items-center justify-center rounded-md text-xs font-bold transition",
                            editable
                              ? "hover:ring-2 hover:ring-brand-300"
                              : "cursor-default",
                            changed ? "ring-2 ring-brand-400" : "",
                            hasError ? "ring-2 ring-rose-400" : "",
                          )}
                          style={style}
                          title={
                            hasError
                              ? (emp.cells[d.date].conflicts || [])
                                  .map((c) => c.message)
                                  .join(" · ")
                              : `${TYPE_LABEL[value.type] || "Unassigned"}${shift ? ` · ${shift.name}` : ""}`
                          }
                        >
                          {label}
                          {conflicts && !hasError ? (
                            <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-400" />
                          ) : null}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={Boolean(cell)}
        onClose={() => setCell(null)}
        title={
          cell
            ? `${cell.employee.name} · ${formatDate(cell.date, { weekday: "long" })}`
            : ""
        }
        description="Choose what this employee works on this date."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCell(null)}>
              Cancel
            </Button>
            <Button onClick={applyCell}>Apply</Button>
          </>
        }
      >
        {cell ? (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              {["SHIFT", "OFF", "HOLIDAY"].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setCell({ ...cell, type: t })}
                  className={cx(
                    "rounded-lg border px-3 py-2 text-xs font-semibold transition",
                    cell.type === t
                      ? "border-brand-500 bg-brand-50 text-brand-700"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                  )}
                >
                  {TYPE_LABEL[t]}
                </button>
              ))}
            </div>
            {cell.type === "SHIFT" ? (
              <Field label="Shift" required>
                <Select
                  value={cell.shiftId || ""}
                  onChange={(e) =>
                    setCell({ ...cell, shiftId: e.target.value })
                  }
                >
                  <option value="">Select a shift</option>
                  {shifts
                    .filter((s) => s.status === "ACTIVE")
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} · {s.name} ({s.startTime}–{s.endTime})
                      </option>
                    ))}
                </Select>
              </Field>
            ) : (
              <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
                {cell.type === "OFF"
                  ? "The employee is not expected to work and will not be marked absent."
                  : "Holiday work, if any, is recorded as off-day work in attendance."}
              </p>
            )}
            <p className="text-[11px] text-slate-400">
              Changes are staged locally; press Save on the roster to apply
              them.
            </p>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        title="Publish this roster?"
        description="Employees are notified immediately. Attendance will follow this schedule."
        footer={
          <>
            <Button variant="secondary" onClick={() => setPublishOpen(false)}>
              Cancel
            </Button>
            <Button loading={publishing} onClick={publish}>
              Publish roster
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            <p>
              <span className="font-semibold">Department:</span>{" "}
              {roster.department?.name}
            </p>
            <p>
              <span className="font-semibold">Week:</span>{" "}
              {formatRange(roster.weekStart, roster.weekEnd)}
            </p>
            <p>
              <span className="font-semibold">Version:</span> {roster.version}
              {pendingCount ? ` → ${roster.version + 1}` : ""}
            </p>
            {pendingCount ? (
              <p className="mt-1 text-amber-600">
                Your {pendingCount} staged change(s) will be saved first.
              </p>
            ) : null}
          </div>
          <Field label="Notes (optional)">
            <Textarea
              rows={2}
              value={publishNotes}
              onChange={(e) => setPublishNotes(e.target.value)}
              placeholder="Release note for the audit trail"
            />
          </Field>
          {summary.errors ? (
            <Alert tone="rose" title="Publishing will be blocked">
              Resolve the {summary.errors} blocking conflict(s) first.
            </Alert>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title="Archive this roster?"
        description="The roster becomes read-only. Recorded attendance keeps its schedule snapshot."
        footer={
          <>
            <Button variant="secondary" onClick={() => setArchiveOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={archive}>
              Archive
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          {roster.department?.name} ·{" "}
          {formatRange(roster.weekStart, roster.weekEnd)}
        </p>
      </Modal>
    </div>
  );
}
