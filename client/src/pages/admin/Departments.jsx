import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiError, get, getWithMeta, patch, post } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import {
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
  Textarea,
  useDebounced,
} from "../../components/ui";
import { Icon } from "../../components/icons";

const EMPTY = {
  name: "",
  code: "",
  description: "",
  headId: "",
  managerId: "",
};

export default function Departments() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [people, setPeople] = useState([]);

  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(null);

  const debounced = useDebounced(search);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getWithMeta("/departments", {
        search: debounced || undefined,
        status: status || undefined,
        page,
        limit: 20,
      });
      setRows(res.data || []);
      setMeta(res.meta || { page, limit: 20, total: 0, totalPages: 1 });
    } catch (err) {
      toast.error("Could not load departments", apiError(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, status, page]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    get("/employees/options")
      .then((res) => setPeople(res || []))
      .catch(() => setPeople([]));
  }, []);

  const startCreate = () => {
    setEditingId(null);
    setForm(EMPTY);
    setOpen(true);
  };

  const startEdit = (d) => {
    setEditingId(d.id);
    setForm({
      name: d.name,
      code: d.code,
      description: d.description || "",
      headId: d.head?.id || "",
      managerId: d.manager?.id || "",
    });
    setOpen(true);
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body = {
        name: form.name,
        code: form.code.toUpperCase(),
        description: form.description || undefined,
        headId: form.headId || undefined,
        managerId: form.managerId || undefined,
      };
      if (editingId) {
        await patch(`/departments/${editingId}`, body);
        toast.success("Department updated");
      } else {
        await post("/departments", body);
        toast.success("Department created");
      }
      setOpen(false);
      load();
    } catch (err) {
      toast.error(
        editingId ? "Update failed" : "Could not create department",
        apiError(err),
      );
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async () => {
    const target = confirm;
    try {
      const next = target.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
      await patch(`/departments/${target.id}/status`, { status: next });
      toast.success(
        next === "ACTIVE" ? "Department reactivated" : "Department deactivated",
      );
      setConfirm(null);
      load();
    } catch (err) {
      toast.error("Could not change status", apiError(err));
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Departments"
        subtitle="Departments own their rosters, shifts and leave approvals. Codes are used in reports."
        actions={
          <Button onClick={startCreate}>
            <Icon name="plus" className="h-4 w-4" /> New department
          </Button>
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
          <SearchInput
            className="w-full sm:w-72"
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search by name or code…"
          />
          <Select
            className="w-full sm:w-40"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </Select>
          <span className="ml-auto text-xs font-medium text-slate-500">
            {meta.total} department(s)
          </span>
        </div>

        {loading && !rows.length ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton h-10" />
            ))}
          </div>
        ) : rows.length ? (
          <>
            <Table
              head={[
                "Department",
                "Code",
                "Head",
                "Manager",
                "Employees",
                "Status",
                "",
              ]}
            >
              {rows.map((d) => (
                <tr key={d.id} className="row-hover">
                  <td className="td">
                    <p className="font-semibold text-slate-800">{d.name}</p>
                    {d.description ? (
                      <p className="max-w-xs truncate text-[11px] text-slate-500">
                        {d.description}
                      </p>
                    ) : null}
                  </td>
                  <td className="td">
                    <Badge tone="brand">{d.code}</Badge>
                  </td>
                  <td className="td text-xs">{d.head?.name || "—"}</td>
                  <td className="td text-xs">{d.manager?.name || "—"}</td>
                  <td className="td">
                    <Link
                      to={`/admin/employees?departmentId=${d.id}`}
                      className="font-mono text-xs font-semibold text-brand-600 hover:underline"
                    >
                      {d.employeeCount}
                    </Link>
                  </td>
                  <td className="td">
                    <Badge
                      tone={d.status === "ACTIVE" ? "emerald" : "slate"}
                      dot
                    >
                      {d.status === "ACTIVE" ? "Active" : "Inactive"}
                    </Badge>
                  </td>
                  <td className="td">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => startEdit(d)}
                      >
                        <Icon name="edit" className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button
                        size="xs"
                        variant={d.status === "ACTIVE" ? "ghost" : "subtle"}
                        className={
                          d.status === "ACTIVE"
                            ? "text-rose-600 hover:bg-rose-50"
                            : ""
                        }
                        onClick={() => setConfirm(d)}
                      >
                        {d.status === "ACTIVE" ? "Deactivate" : "Activate"}
                      </Button>
                    </div>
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
              title="No departments yet"
              description="Create your first department to start rostering."
              icon={<Icon name="briefcase" className="h-10 w-10" />}
            />
          </div>
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editingId ? "Edit department" : "New department"}
        description="The code is locked once rosters exist for the department."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button loading={saving} onClick={submit}>
              {editingId ? "Save changes" : "Create department"}
            </Button>
          </>
        }
      >
        <form onSubmit={submit} className="space-y-4">
          <Field label="Name" required>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
          </Field>
          <Field
            label="Code"
            required
            hint="2–10 letters or digits, stored in upper case."
          >
            <Input
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              required
              maxLength={10}
            />
          </Field>
          <Field label="Description">
            <Textarea
              value={form.description}
              onChange={(e) =>
                setForm({ ...form, description: e.target.value })
              }
              rows={3}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Department head">
              <Select
                value={form.headId}
                onChange={(e) => setForm({ ...form, headId: e.target.value })}
              >
                <option value="">None</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.employeeCode} · {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Default approver"
              hint="Used when an employee has no reporting manager."
            >
              <Select
                value={form.managerId}
                onChange={(e) =>
                  setForm({ ...form, managerId: e.target.value })
                }
              >
                <option value="">None</option>
                {people
                  .filter((p) => p.role !== "EMPLOYEE")
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.employeeCode} · {p.name}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        title={
          confirm?.status === "ACTIVE"
            ? "Deactivate department?"
            : "Reactivate department?"
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant={confirm?.status === "ACTIVE" ? "danger" : "success"}
              onClick={changeStatus}
            >
              {confirm?.status === "ACTIVE" ? "Deactivate" : "Activate"}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          A department can only be deactivated when it has no active employees.
          Existing rosters and attendance are preserved.
        </p>
      </Modal>
    </div>
  );
}
