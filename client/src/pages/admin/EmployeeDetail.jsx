import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { apiError, get, patch, post } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
  Table,
  Tabs,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import StatusPill from "../../components/StatusPill";
import { formatDate, formatMinutes, todayStr } from "../../lib/format";

const WEEK_DAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];

export default function EmployeeDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [employee, setEmployee] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("overview");
  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const [summary, setSummary] = useState(null);
  const [balances, setBalances] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [managers, setManagers] = useState([]);
  const [shifts, setShifts] = useState([]);

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [credentials, setCredentials] = useState(null);
  const [confirmStatus, setConfirmStatus] = useState(false);

  const loadEmployee = useCallback(async () => {
    setLoading(true);
    try {
      const data = await get(`/employees/${id}`);
      setEmployee(data);
      setForm({
        firstName: data.firstName,
        lastName: data.lastName,
        phone: data.phone || "",
        designation: data.designation,
        role: data.role,
        departmentId: data.department?.id || "",
        reportingManagerId: data.reportingManager?.id || "",
        weeklyOffDays: data.weeklyOffDays || [6, 0],
      });
    } catch (err) {
      toast.error("Could not load employee", apiError(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    loadEmployee();
  }, [loadEmployee]);

  useEffect(() => {
    (async () => {
      try {
        const [dept, mgr, shift] = await Promise.all([
          get("/departments/options"),
          get("/employees/options", { role: "MANAGER" }),
          get("/shifts"),
        ]);
        setDepartments(dept || []);
        setManagers(mgr || []);
        setShifts(shift || []);
      } catch {
        /* optional lookups */
      }
    })();
  }, []);

  useEffect(() => {
    if (!employee) return;
    (async () => {
      try {
        const [s, b] = await Promise.all([
          get(`/employees/${id}/attendance-summary`, { month }),
          get(`/leave/balances/${id}`, { year: Number(month.slice(0, 4)) }),
        ]);
        setSummary(s);
        setBalances(b || []);
      } catch (err) {
        toast.error("Could not load history", apiError(err));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employee, month, id]);

  const save = async () => {
    setSaving(true);
    try {
      const updated = await patch(`/employees/${id}`, {
        firstName: form.firstName,
        lastName: form.lastName,
        phone: form.phone,
        designation: form.designation,
        role: form.role,
        departmentId: form.departmentId,
        reportingManagerId: form.reportingManagerId || null,
        weeklyOffDays: form.weeklyOffDays,
      });
      setEmployee((prev) => ({ ...prev, ...updated }));
      setEditing(false);
      toast.success("Employee updated");
      if (form.role !== employee.role)
        toast.warning(
          "Role changed",
          "The user must sign in again for the new role to apply.",
        );
    } catch (err) {
      toast.error("Update failed", apiError(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async () => {
    const next = employee.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    try {
      await patch(`/employees/${id}/status`, { status: next });
      setEmployee((prev) => ({ ...prev, status: next }));
      setConfirmStatus(false);
      toast.success(
        next === "ACTIVE" ? "Account reactivated" : "Account deactivated",
      );
    } catch (err) {
      toast.error("Could not change status", apiError(err));
    }
  };

  const resetPassword = async () => {
    try {
      const res = await post(`/employees/${id}/reset-password`, {});
      setCredentials(res);
      toast.success("Temporary password generated");
    } catch (err) {
      toast.error("Could not reset the password", apiError(err));
    }
  };

  const toggleOff = (day) =>
    setForm((f) => ({
      ...f,
      weeklyOffDays: f.weeklyOffDays.includes(day)
        ? f.weeklyOffDays.filter((d) => d !== day)
        : [...f.weeklyOffDays, day],
    }));

  if (loading && !employee) {
    return (
      <div className="space-y-4">
        <PageHeader title="Employee profile" />
        <LoadingBlock rows={5} />
      </div>
    );
  }
  if (!employee) {
    return (
      <EmptyState
        title="Employee not found"
        description="They may have been removed or moved out of your scope."
      />
    );
  }

  const totals = summary?.totals || {};

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
        <Link to="/admin/employees" className="hover:text-brand-600">
          Employees
        </Link>
        <Icon name="chevronRight" className="h-3 w-3" />
        <span className="text-slate-700">{employee.name}</span>
      </div>

      <PageHeader
        title={employee.name}
        subtitle={`${employee.designation} · ${employee.department?.name || "No department"}`}
        actions={
          <>
            <Button variant="secondary" onClick={() => setEditing(true)}>
              <Icon name="edit" className="h-4 w-4" /> Edit
            </Button>
            <Button
              variant={employee.status === "ACTIVE" ? "danger" : "success"}
              onClick={() => setConfirmStatus(true)}
            >
              <Icon
                name={employee.status === "ACTIVE" ? "stop" : "check"}
                className="h-4 w-4"
              />
              {employee.status === "ACTIVE" ? "Deactivate" : "Reactivate"}
            </Button>
          </>
        }
      />

      {credentials ? (
        <Alert tone="amber" title="Temporary password generated">
          Give this to {credentials.email}; they must change it at next sign-in.
          <div className="mt-2 flex items-center gap-2">
            <code className="rounded bg-white px-2 py-1 font-mono text-[11px] text-slate-700 ring-1 ring-amber-200">
              {credentials.temporaryPassword}
            </code>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => setCredentials(null)}
            >
              Dismiss
            </Button>
          </div>
        </Alert>
      ) : null}

      <Card>
        <div className="flex flex-wrap items-center gap-4 p-5">
          <Avatar name={employee.name} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-lg font-bold text-slate-900">
                {employee.name}
              </p>
              <StatusPill kind="role" value={employee.role} />
              <Badge
                tone={employee.status === "ACTIVE" ? "emerald" : "slate"}
                dot
              >
                {employee.status === "ACTIVE" ? "Active" : "Inactive"}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              <span className="font-mono">{employee.employeeCode}</span> ·{" "}
              {employee.email}
              {employee.phone ? ` · ${employee.phone}` : ""}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs">
            <span className="font-semibold uppercase tracking-wide text-slate-400">
              Department
            </span>
            <span className="text-slate-700">
              {employee.department?.name || "—"}
            </span>
            <span className="font-semibold uppercase tracking-wide text-slate-400">
              Manager
            </span>
            <span className="text-slate-700">
              {employee.reportingManager?.name || "—"}
            </span>
            <span className="font-semibold uppercase tracking-wide text-slate-400">
              Joined
            </span>
            <span className="text-slate-700">
              {employee.joinDate ? formatDate(employee.joinDate) : "—"}
            </span>
            <span className="font-semibold uppercase tracking-wide text-slate-400">
              Weekly off
            </span>
            <span className="text-slate-700">
              {(employee.weeklyOffDays || [])
                .map((d) => WEEK_DAYS.find((w) => w.value === d)?.label)
                .join(", ") || "—"}
            </span>
          </div>
        </div>
      </Card>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "overview", label: "Overview" },
          { value: "attendance", label: "Attendance" },
          { value: "leave", label: "Leave balances" },
        ]}
      />

      {tab === "overview" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card className="card-pad">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Days present
            </p>
            <p className="mt-2 text-2xl font-bold text-emerald-600">
              {totals.present || 0}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {totals.late || 0} late · {totals.halfDay || 0} half day
            </p>
          </Card>
          <Card className="card-pad">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Absences
            </p>
            <p className="mt-2 text-2xl font-bold text-rose-600">
              {totals.absent || 0}
            </p>
            <p className="mt-1 text-xs text-slate-500">{month}</p>
          </Card>
          <Card className="card-pad">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Hours worked
            </p>
            <p className="mt-2 text-2xl font-bold text-slate-800">
              {formatMinutes(totals.workedMinutes || 0)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {formatMinutes(totals.overtimeMinutes || 0)} overtime
            </p>
          </Card>
          <Card className="card-pad">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Leave taken
            </p>
            <p className="mt-2 text-2xl font-bold text-sky-600">
              {totals.leave || 0}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {totals.holiday || 0} holidays · {totals.weeklyOff || 0} offs
            </p>
          </Card>
        </div>
      ) : null}

      {tab === "attendance" ? (
        <Card>
          <CardHeader
            title="Monthly attendance"
            subtitle="Derived from punch sessions and approved leave"
            action={
              <Input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="w-40"
              />
            }
          />
          {summary?.days?.length ? (
            <Table
              head={["Date", "Status", "Shift", "Worked", "Late", "Overtime"]}
            >
              {summary.days.map((d) => (
                <tr key={d._id || d.workDate} className="row-hover">
                  <td className="td">
                    {formatDate(d.workDate, { weekday: "short" })}
                  </td>
                  <td className="td">
                    <StatusPill kind="attendance" value={d.status} />
                  </td>
                  <td className="td text-xs font-mono">
                    {d.shift?.code || "—"}
                  </td>
                  <td className="td font-mono text-xs">
                    {formatMinutes(d.workedMinutes || 0)}
                  </td>
                  <td className="td font-mono text-xs">
                    {d.lateMinutes ? formatMinutes(d.lateMinutes) : "—"}
                  </td>
                  <td className="td font-mono text-xs">
                    {d.overtimeMinutes ? formatMinutes(d.overtimeMinutes) : "—"}
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <div className="p-4">
              <EmptyState
                title="No attendance recorded"
                description="Nothing has been marked for this month yet."
              />
            </div>
          )}
        </Card>
      ) : null}

      {tab === "leave" ? (
        <Card>
          <CardHeader
            title="Leave balances"
            subtitle={`Calendar year ${month.slice(0, 4)}`}
          />
          {balances.length ? (
            <Table
              head={[
                "Leave type",
                "Allocated",
                "Carried",
                "Used",
                "Pending",
                "Available",
              ]}
            >
              {balances.map((b) => (
                <tr key={b.id} className="row-hover">
                  <td className="td font-medium text-slate-800">
                    {b.leaveType?.name || "—"}
                  </td>
                  <td className="td font-mono text-xs">{b.allocated}</td>
                  <td className="td font-mono text-xs">{b.carriedForward}</td>
                  <td className="td font-mono text-xs">{b.used}</td>
                  <td className="td font-mono text-xs">{b.pending}</td>
                  <td className="td">
                    <Badge tone={b.available > 0 ? "emerald" : "rose"}>
                      {b.available} day(s)
                    </Badge>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <div className="p-4">
              <EmptyState
                title="No balances"
                description="Leave balances are created when the employee joins."
              />
            </div>
          )}
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title="Account controls"
          subtitle="Administrative actions are audit logged"
        />
        <div className="flex flex-wrap gap-2 card-pad">
          <Button variant="secondary" onClick={resetPassword}>
            <Icon name="refresh" className="h-4 w-4" /> Reset password
          </Button>
          <Button variant="ghost" onClick={() => navigate("/admin/employees")}>
            <Icon name="arrowLeft" className="h-4 w-4" /> Back to directory
          </Button>
        </div>
      </Card>

      <Modal
        open={editing}
        onClose={() => setEditing(false)}
        title={`Edit ${employee.name}`}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button loading={saving} onClick={save}>
              Save changes
            </Button>
          </>
        }
      >
        {form ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name">
              <Input
                value={form.firstName}
                onChange={(e) =>
                  setForm({ ...form, firstName: e.target.value })
                }
              />
            </Field>
            <Field label="Last name">
              <Input
                value={form.lastName}
                onChange={(e) => setForm({ ...form, lastName: e.target.value })}
              />
            </Field>
            <Field label="Phone">
              <Input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </Field>
            <Field label="Designation">
              <Input
                value={form.designation}
                onChange={(e) =>
                  setForm({ ...form, designation: e.target.value })
                }
              />
            </Field>
            <Field label="Department">
              <Select
                value={form.departmentId}
                onChange={(e) =>
                  setForm({ ...form, departmentId: e.target.value })
                }
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Reporting manager">
              <Select
                value={form.reportingManagerId}
                onChange={(e) =>
                  setForm({ ...form, reportingManagerId: e.target.value })
                }
              >
                <option value="">None</option>
                {managers
                  .filter((m) => String(m.id) !== String(employee.id))
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.employeeCode} · {m.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Role" hint="Changing a role signs the user out.">
              <Select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
              >
                <option value="EMPLOYEE">Employee</option>
                <option value="MANAGER">Manager</option>
                <option value="ADMIN">Administrator</option>
              </Select>
            </Field>
            <Field label="Default shift">
              <Select
                value={form.defaultShiftId || ""}
                onChange={(e) =>
                  setForm({ ...form, defaultShiftId: e.target.value })
                }
              >
                <option value="">None</option>
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="sm:col-span-2">
              <p className="label">Weekly off days</p>
              <div className="flex flex-wrap gap-1.5">
                {WEEK_DAYS.map((d) => {
                  const active = form.weeklyOffDays.includes(d.value);
                  return (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() => toggleOff(d.value)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 ring-inset transition ${
                        active
                          ? "bg-brand-600 text-white ring-brand-600"
                          : "bg-white text-slate-600 ring-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={confirmStatus}
        onClose={() => setConfirmStatus(false)}
        title={
          employee.status === "ACTIVE"
            ? "Deactivate this account?"
            : "Reactivate this account?"
        }
        description={
          employee.status === "ACTIVE"
            ? "The user loses access immediately and all sessions are revoked. Historical records are kept."
            : "The user regains access with their existing password."
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmStatus(false)}>
              Cancel
            </Button>
            <Button
              variant={employee.status === "ACTIVE" ? "danger" : "success"}
              onClick={toggleStatus}
            >
              {employee.status === "ACTIVE" ? "Deactivate" : "Reactivate"}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Employee <span className="font-semibold">{employee.name}</span> (
          {employee.employeeCode}).
        </p>
      </Modal>
    </div>
  );
}
