import { useCallback, useEffect, useState } from "react";
import { apiError, get, post } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Table,
  Tabs,
  Textarea,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import StatusPill from "../../components/StatusPill";
import {
  DOW,
  formatDate,
  formatMinutes,
  formatTime,
  todayStr,
} from "../../lib/format";

const STATUSES = [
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

export default function AttendanceBoard() {
  const toast = useToast();
  const [tab, setTab] = useState("board");

  const [date, setDate] = useState(todayStr());
  const [departmentId, setDepartmentId] = useState("");
  const [status, setStatus] = useState("");
  const [board, setBoard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [departments, setDepartments] = useState([]);

  const [corrections, setCorrections] = useState([]);
  const [correctionMeta, setCorrectionMeta] = useState({ total: 0 });
  const [correctionStatus, setCorrectionStatus] = useState("PENDING_MANAGER");
  const [correctionsLoading, setCorrectionsLoading] = useState(true);
  const [deciding, setDeciding] = useState(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  const loadBoard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get("/attendance/team", {
        date,
        departmentId: departmentId || undefined,
        status: status || undefined,
      });
      setBoard(res);
    } catch (err) {
      toast.error("Could not load attendance", apiError(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, departmentId, status]);

  const loadCorrections = useCallback(async () => {
    setCorrectionsLoading(true);
    try {
      const res = await get("/attendance/corrections", {
        status: correctionStatus || undefined,
        limit: 50,
      });
      setCorrections(res?.rows || []);
      setCorrectionMeta({ total: res?.total || 0 });
    } catch (err) {
      toast.error("Could not load corrections", apiError(err));
    } finally {
      setCorrectionsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [correctionStatus]);

  useEffect(() => {
    if (tab === "board") loadBoard();
  }, [tab, loadBoard]);

  useEffect(() => {
    if (tab === "corrections") loadCorrections();
  }, [tab, loadCorrections]);

  useEffect(() => {
    get("/departments/options")
      .then((res) => setDepartments(res || []))
      .catch(() => setDepartments([]));
  }, []);

  const decide = async (decision) => {
    setBusy(true);
    try {
      await post(`/attendance/corrections/${deciding.id}/decide`, {
        decision,
        comment: comment || undefined,
      });
      toast.success(
        decision === "APPROVE" ? "Correction approved" : "Correction rejected",
      );
      setDeciding(null);
      setComment("");
      loadCorrections();
    } catch (err) {
      toast.error("Could not record the decision", apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const rows = board?.rows || [];
  const tally = board?.tally || {};

  return (
    <div className="space-y-5">
      <PageHeader
        title="Attendance"
        subtitle="Punch sessions drive the status engine. Corrections let employees fix missed punches with an audit trail."
        actions={
          <Button
            variant="secondary"
            onClick={tab === "board" ? loadBoard : loadCorrections}
          >
            <Icon name="refresh" className="h-4 w-4" /> Refresh
          </Button>
        }
      />

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "board", label: "Daily board" },
          {
            value: "corrections",
            label: "Corrections",
            count: correctionMeta.total || undefined,
          },
        ]}
      />

      {tab === "board" ? (
        <>
          <Card>
            <div className="flex flex-wrap items-end gap-2 border-b border-slate-200 p-3">
              <Field label="Date" className="w-full sm:w-44">
                <Input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </Field>
              <Field label="Department" className="w-full sm:w-48">
                <Select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                >
                  <option value="">All departments</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Status" className="w-full sm:w-44">
                <Select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="">All statuses</option>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s.replace(/_/g, " ")}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                {[
                  "PRESENT",
                  "LATE",
                  "ABSENT",
                  "LEAVE",
                  "WEEKLY_OFF",
                  "NOT_STARTED",
                ].map((s) => (
                  <span
                    key={s}
                    className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200"
                  >
                    {s.replace(/_/g, " ").toLowerCase()}
                    <span className="font-bold text-slate-800">
                      {tally[s] || 0}
                    </span>
                  </span>
                ))}
              </div>
            </div>

            {loading && !board ? (
              <div className="space-y-2 p-4">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="skeleton h-10" />
                ))}
              </div>
            ) : rows.length ? (
              <Table
                head={[
                  "Employee",
                  "Department",
                  "Status",
                  "Shift",
                  "First in",
                  "Last out",
                  "Worked",
                  "Late",
                ]}
              >
                {rows.map((r) => (
                  <tr key={String(r.employee.id)} className="row-hover">
                    <td className="td">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={r.employee.name} size="sm" />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-slate-800">
                            {r.employee.name}
                          </span>
                          <span className="block text-[11px] text-slate-500">
                            {r.employee.employeeCode} · {r.employee.designation}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="td text-xs">
                      {r.employee.department || "—"}
                    </td>
                    <td className="td">
                      <StatusPill
                        kind="attendance"
                        value={r.attendance.status || "NOT_STARTED"}
                      />
                    </td>
                    <td className="td font-mono text-xs">
                      {r.attendance.shift?.code || "—"}
                    </td>
                    <td className="td font-mono text-xs">
                      {r.attendance.firstInLabel || "—"}
                    </td>
                    <td className="td font-mono text-xs">
                      {r.attendance.lastOutLabel || "—"}
                    </td>
                    <td className="td font-mono text-xs">
                      {formatMinutes(r.attendance.workedMinutes || 0)}
                    </td>
                    <td className="td font-mono text-xs">
                      {r.attendance.lateMinutes
                        ? formatMinutes(r.attendance.lateMinutes)
                        : "—"}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <div className="p-4">
                <EmptyState
                  title="Nothing to show for this selection"
                  description={`No attendance rows for ${formatDate(date, { weekday: "short" })}${status ? ` with status ${status}` : ""}.`}
                  icon={<Icon name="check" className="h-10 w-10" />}
                />
              </div>
            )}
          </Card>

          <p className="text-[11px] text-slate-400">
            Present, late and half day are derived from closed punch sessions.
            Absences flip from “not started” only after the shift start, grace
            period and auto-absent offset have passed.
          </p>
        </>
      ) : (
        <Card>
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
            <Select
              className="w-full sm:w-56"
              value={correctionStatus}
              onChange={(e) => setCorrectionStatus(e.target.value)}
            >
              <option value="PENDING_MANAGER">Pending</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
              <option value="CANCELLED">Cancelled</option>
              <option value="">All</option>
            </Select>
            <span className="ml-auto text-xs font-medium text-slate-500">
              {correctionMeta.total} request(s)
            </span>
          </div>

          {correctionsLoading && !corrections.length ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="skeleton h-12" />
              ))}
            </div>
          ) : corrections.length ? (
            <Table
              head={[
                "Employee",
                "Work date",
                "Type",
                "Requested window",
                "Reason",
                "Status",
                "",
              ]}
            >
              {corrections.map((c) => (
                <tr key={c.id} className="row-hover">
                  <td className="td">
                    <p className="font-semibold text-slate-800">
                      {c.employee?.name || "—"}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {c.employee?.employeeCode}
                    </p>
                  </td>
                  <td className="td text-xs">
                    {formatDate(c.workDate, { weekday: "short" })}
                  </td>
                  <td className="td">
                    <Badge tone="slate">{c.type.replace(/_/g, " ")}</Badge>
                  </td>
                  <td className="td font-mono text-[11px] text-slate-600">
                    {formatTime(c.requestedInAt)}
                    {" → "}
                    {formatTime(c.requestedOutAt)}
                  </td>
                  <td
                    className="td max-w-xs truncate text-xs text-slate-600"
                    title={c.reason}
                  >
                    {c.reason}
                  </td>
                  <td className="td">
                    <StatusPill kind="correction" value={c.status} />
                  </td>
                  <td className="td text-right">
                    {c.status === "PENDING_MANAGER" ? (
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() => setDeciding(c)}
                      >
                        Review
                      </Button>
                    ) : (
                      <span className="text-[11px] text-slate-400">
                        {c.approvalSteps?.[0]?.comment || "Closed"}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <div className="p-4">
              <EmptyState
                title="No corrections here"
                description="Employees can raise a correction from their attendance page."
              />
            </div>
          )}
        </Card>
      )}

      <Modal
        open={Boolean(deciding)}
        onClose={() => setDeciding(null)}
        title="Review punch correction"
        description={
          deciding
            ? `${deciding.employee?.name} · ${formatDate(deciding.workDate)}`
            : ""
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeciding(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() => decide("REJECT")}
            >
              Reject
            </Button>
            <Button
              variant="success"
              loading={busy}
              onClick={() => decide("APPROVE")}
            >
              Approve
            </Button>
          </>
        }
      >
        {deciding ? (
          <div className="space-y-3 text-sm">
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              <p>
                <span className="font-semibold">Type:</span>{" "}
                {deciding.type.replace(/_/g, " ")}
              </p>
              <p className="mt-1">
                <span className="font-semibold">Requested in:</span>{" "}
                {formatTime(deciding.requestedInAt)}
              </p>
              <p className="mt-1">
                <span className="font-semibold">Requested out:</span>{" "}
                {formatTime(deciding.requestedOutAt)}
              </p>
            </div>
            <p className="text-xs text-slate-600">{deciding.reason}</p>
            <Field
              label="Comment"
              hint="Stored on the approval step and shown to the employee."
            >
              <Textarea
                rows={2}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            </Field>
            <p className="text-[11px] text-slate-400">
              Approving rebuilds the attendance day from the corrected punches
              and recalculates worked and late minutes.
            </p>
          </div>
        ) : null}
      </Modal>

      <p className="text-[11px] text-slate-400">
        Board for {DOW[new Date(date).getDay()]} · {date}
      </p>
    </div>
  );
}
