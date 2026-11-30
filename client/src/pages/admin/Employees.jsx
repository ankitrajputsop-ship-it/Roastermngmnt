import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { apiError, get, getWithMeta, post } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  Table,
  useDebounced,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import StatusPill from "../../components/StatusPill";
import { formatDate, todayStr } from "../../lib/format";

const EMPTY = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  departmentId: "",
  designation: "",
  role: "EMPLOYEE",
  reportingManagerId: "",
  defaultShiftId: "",
  joinDate: todayStr(),
};

const WEEK_DAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];

export default function Employees() {
  const toast = useToast();
  const [params] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [departmentId, setDepartmentId] = useState(
    params.get("departmentId") || "",
  );
  const [role, setRole] = useState("");
  const [page, setPage] = useState(1);

  const [departments, setDepartments] = useState([]);
  const [managers, setManagers] = useState([]);
  const [shifts, setShifts] = useState([]);

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [weeklyOff, setWeeklyOff] = useState([6, 0]);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState(null);

  const debounced = useDebounced(search);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getWithMeta("/employees", {
        search: debounced || undefined,
        departmentId: departmentId || undefined,
        role: role || undefined,
        page,
        limit: 20,
      });
      setRows(res.data || []);
      setMeta(res.meta || { page, limit: 20, total: 0, totalPages: 1 });
    } catch (err) {
      toast.error("Could not load employees", apiError(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, departmentId, role, page]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    (async () => {
      try {
        const [dept, mgr, shift] = await Promise.all([
          get("/departments/options"),
          get("/employees/options", { role: "MANAGER" }),
          get("/shifts", { status: "ACTIVE" }),
        ]);
        setDepartments(dept || []);
        setManagers(mgr || []);
        setShifts(shift || []);
      } catch {
        /* filters degrade gracefully */
      }
    })();
  }, []);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const toggleOff = (day) =>
    setWeeklyOff((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day],
    );

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await post("/employees", {
        ...form,
        reportingManagerId: form.reportingManagerId || null,
        defaultShiftId: form.defaultShiftId || null,
        weeklyOffDays: weeklyOff,
      });
      setCreated(res.credentials);
      setForm(EMPTY);
      setWeeklyOff([6, 0]);
      setOpen(false);
      toast.success(
        "Employee created",
        `${res.employee.name} · ${res.employee.employeeCode}`,
      );
      load();
    } catch (err) {
      toast.error("Could not create employee", apiError(err));
    } finally {
      setSaving(false);
    }
  };

  const departmentName = useMemo(() => {
    const map = new Map(departments.map((d) => [String(d.id), d.code]));
    return (d) => (d && d.code ? d.code : map.get(String(d?.id)) || "—");
  }, [departments]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Employees"
        subtitle="Directory of everyone with an account. Roles drive what each person can see and approve."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Icon name="plus" className="h-4 w-4" /> New employee
          </Button>
        }
      />

      {created ? (
        <Alert tone="emerald" title="Temporary credentials generated">
          Share these with {created.email} — the user must change the password
          after the first sign-in.
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="rounded bg-white px-2 py-1 font-mono text-[11px] text-slate-700 ring-1 ring-emerald-200">
              {created.email}
            </code>
            <code className="rounded bg-white px-2 py-1 font-mono text-[11px] text-slate-700 ring-1 ring-emerald-200">
              {created.temporaryPassword}
            </code>
            <Button size="xs" variant="ghost" onClick={() => setCreated(null)}>
              Dismiss
            </Button>
          </div>
        </Alert>
      ) : null}

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
          <SearchInput
            className="w-full sm:w-72"
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search name, code or email…"
          />
          <Select
            className="w-full sm:w-48"
            value={departmentId}
            onChange={(e) => {
              setDepartmentId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
          <Select
            className="w-full sm:w-40"
            value={role}
            onChange={(e) => {
              setRole(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All roles</option>
            <option value="ADMIN">Administrator</option>
            <option value="MANAGER">Manager</option>
            <option value="EMPLOYEE">Employee</option>
          </Select>
          <span className="ml-auto text-xs font-medium text-slate-500">
            {meta.total} employee(s)
          </span>
        </div>

        {loading && !rows.length ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="skeleton h-10" />
            ))}
          </div>
        ) : rows.length ? (
          <>
            <Table
              head={[
                "Employee",
                "Code",
                "Department",
                "Designation",
                "Role",
                "Status",
                "Joined",
                "",
              ]}
            >
              {rows.map((e) => (
                <tr key={e.id} className="row-hover">
                  <td className="td">
                    <Link
                      to={`/admin/employees/${e.id}`}
                      className="flex items-center gap-2.5"
                    >
                      <Avatar name={`${e.firstName} ${e.lastName}`} size="sm" />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-slate-800">
                          {e.firstName} {e.lastName}
                        </span>
                        <span className="block truncate text-[11px] text-slate-500">
                          {e.email}
                        </span>
                      </span>
                    </Link>
                  </td>
                  <td className="td font-mono text-xs">{e.employeeCode}</td>
                  <td className="td">{departmentName(e.department)}</td>
                  <td className="td max-w-[14rem] truncate">{e.designation}</td>
                  <td className="td">
                    <StatusPill kind="role" value={e.role} />
                  </td>
                  <td className="td">
                    <Badge
                      tone={e.status === "ACTIVE" ? "emerald" : "slate"}
                      dot
                    >
                      {e.status === "ACTIVE" ? "Active" : "Inactive"}
                    </Badge>
                  </td>
                  <td className="td text-xs text-slate-500">
                    {e.joinDate ? formatDate(e.joinDate) : "—"}
                  </td>
                  <td className="td text-right">
                    <Link
                      to={`/admin/employees/${e.id}`}
                      className="text-xs font-semibold text-brand-600 hover:underline"
                    >
                      Open
                    </Link>
                  </td>
                </tr>
              ))}
            </Table>
            <Pagination
              page={meta.page}
              totalPages={meta.totalPages}
              total={meta.total}
              limit={meta.limit}
              onChange={setPage}
            />
          </>
        ) : (
          <div className="p-4">
            <EmptyState
              title="No employees match these filters"
              description="Try clearing the search or choosing a different department."
              icon={<Icon name="users" className="h-10 w-10" />}
            />
          </div>
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="New employee"
        description="A user account and opening leave balances are created automatically."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={submit}>
              Create employee
            </Button>
          </>
        }
      >
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <Field label="First name" required>
            <Input
              value={form.firstName}
              onChange={set("firstName")}
              required
            />
          </Field>
          <Field label="Last name" required>
            <Input value={form.lastName} onChange={set("lastName")} required />
          </Field>
          <Field label="Work email" required>
            <Input
              type="email"
              value={form.email}
              onChange={set("email")}
              required
            />
          </Field>
          <Field label="Phone">
            <Input
              value={form.phone}
              onChange={set("phone")}
              placeholder="Optional"
            />
          </Field>
          <Field label="Department" required>
            <Select
              value={form.departmentId}
              onChange={set("departmentId")}
              required
            >
              <option value="">Select a department</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Designation" required>
            <Input
              value={form.designation}
              onChange={set("designation")}
              required
            />
          </Field>
          <Field
            label="Role"
            hint="Managers can approve leave for their department."
          >
            <Select value={form.role} onChange={set("role")}>
              <option value="EMPLOYEE">Employee</option>
              <option value="MANAGER">Manager</option>
              <option value="ADMIN">Administrator</option>
            </Select>
          </Field>
          <Field label="Reporting manager">
            <Select
              value={form.reportingManagerId}
              onChange={set("reportingManagerId")}
            >
              <option value="">None</option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.employeeCode} · {m.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Default shift"
            hint="Used when no roster is published for the week."
          >
            <Select
              value={form.defaultShiftId}
              onChange={set("defaultShiftId")}
            >
              <option value="">None</option>
              {shifts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} · {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Join date">
            <Input
              type="date"
              value={form.joinDate}
              onChange={set("joinDate")}
            />
          </Field>
          <div className="sm:col-span-2">
            <p className="label">Weekly off days</p>
            <div className="flex flex-wrap gap-1.5">
              {WEEK_DAYS.map((d) => {
                const active = weeklyOff.includes(d.value);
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
          <p className="sm:col-span-2 text-xs text-slate-500">
            Leave the password blank to auto-generate one. The credentials are
            shown once after creation.
          </p>
        </form>
      </Modal>
    </div>
  );
}
