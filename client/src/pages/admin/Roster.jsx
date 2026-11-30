import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiError, get, post } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import {
  Alert,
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
  Textarea,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import StatusPill from "../../components/StatusPill";
import {
  addDays,
  formatDate,
  formatRange,
  mondayOf,
  todayStr,
} from "../../lib/format";

const MODES = [
  { value: "ROTATION", label: "Rotation — spread staff across shifts" },
  { value: "SAME_SHIFT", label: "Same shift — everyone on one shift" },
  { value: "COPY_PREVIOUS", label: "Copy previous week" },
];

export default function RosterList() {
  const toast = useToast();
  const navigate = useNavigate();

  const [weekStart, setWeekStart] = useState(mondayOf(todayStr()));
  const [departmentId, setDepartmentId] = useState("");
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  const [departments, setDepartments] = useState([]);
  const [shifts, setShifts] = useState([]);

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    departmentId: "",
    weekStart: mondayOf(todayStr()),
    mode: "ROTATION",
    shiftId: "",
    notes: "",
  });
  const [saving, setSaving] = useState(false);
  const [archiving, setArchiving] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get("/rosters", {
        weekStart: weekStart || undefined,
        departmentId: departmentId || undefined,
        status: status || undefined,
      });
      setRows(res || []);
    } catch (err) {
      toast.error("Could not load rosters", apiError(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart, departmentId, status]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    (async () => {
      try {
        const [dept, shift] = await Promise.all([
          get("/departments/options"),
          get("/shifts", { status: "ACTIVE" }),
        ]);
        setDepartments(dept || []);
        setShifts(shift || []);
        if ((dept || []).length)
          setForm((f) => ({
            ...f,
            departmentId: f.departmentId || dept[0].id,
          }));
      } catch {
        /* optional */
      }
    })();
  }, []);

  const weekEnd = useMemo(() => addDays(weekStart, 6), [weekStart]);

  const generate = async () => {
    if (!form.departmentId) {
      toast.warning("Choose a department first");
      return;
    }
    setSaving(true);
    try {
      const res = await post("/rosters/generate", {
        departmentId: form.departmentId,
        weekStart: mondayOf(form.weekStart),
        mode: form.mode,
        shiftId:
          form.mode === "SAME_SHIFT" ? form.shiftId || undefined : undefined,
        notes: form.notes || undefined,
      });
      toast.success(
        "Draft generated",
        `${res.stats.assignedCells} shift assignment(s) created.`,
      );
      setOpen(false);
      navigate(`/admin/roster/${res.roster.id}`);
    } catch (err) {
      toast.error("Generation failed", apiError(err));
    } finally {
      setSaving(false);
    }
  };

  const archive = async () => {
    try {
      await post(`/rosters/${archiving.id}/archive`, {});
      toast.success("Roster archived");
      setArchiving(null);
      load();
    } catch (err) {
      toast.error("Could not archive", apiError(err));
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Roster"
        subtitle="Weekly rosters are drafted, validated and published per department. Publishing notifies every assigned employee."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Icon name="plus" className="h-4 w-4" /> Generate draft
          </Button>
        }
      />

      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setWeekStart(addDays(weekStart, -7))}
              aria-label="Previous week"
            >
              <Icon name="chevronLeft" className="h-4 w-4" />
            </Button>
            <div className="min-w-[11rem] text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Week
              </p>
              <p className="text-sm font-semibold text-slate-800">
                {formatRange(weekStart, weekEnd)}
              </p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setWeekStart(addDays(weekStart, 7))}
              aria-label="Next week"
            >
              <Icon name="chevronRight" className="h-4 w-4" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setWeekStart(mondayOf(todayStr()))}
            >
              This week
            </Button>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Select
              className="w-full sm:w-48"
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
            <Select
              className="w-full sm:w-36"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="PUBLISHED">Published</option>
              <option value="ARCHIVED">Archived</option>
            </Select>
          </div>
        </div>

        {loading && !rows.length ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton h-10" />
            ))}
          </div>
        ) : rows.length ? (
          <Table
            head={[
              "Department",
              "Week",
              "Status",
              "Version",
              "Assignments",
              "Conflicts",
              "",
            ]}
          >
            {rows.map((r) => (
              <tr key={r.id} className="row-hover">
                <td className="td">
                  <p className="font-semibold text-slate-800">
                    {r.department?.name || "—"}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {r.department?.code}
                  </p>
                </td>
                <td className="td">
                  <p className="text-sm text-slate-700">
                    {formatRange(r.weekStart, r.weekEnd)}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {r.isoWeek || ""}
                  </p>
                </td>
                <td className="td">
                  <StatusPill kind="roster" value={r.status} />
                </td>
                <td className="td font-mono text-xs">v{r.version}</td>
                <td className="td text-xs text-slate-600">
                  {r.stats
                    ? `${r.stats.assignedCells} shift · ${r.stats.offCells} off · ${r.stats.holidayCells} holiday`
                    : "—"}
                </td>
                <td className="td">
                  {r.stats?.errors ? (
                    <Badge tone="rose">{r.stats.errors} error(s)</Badge>
                  ) : r.stats?.warnings ? (
                    <Badge tone="amber">{r.stats.warnings} warning(s)</Badge>
                  ) : (
                    <Badge tone="emerald">Clean</Badge>
                  )}
                </td>
                <td className="td">
                  <div className="flex items-center justify-end gap-1">
                    <Link to={`/admin/roster/${r.id}`}>
                      <Button
                        size="xs"
                        variant={r.status === "DRAFT" ? "primary" : "secondary"}
                      >
                        {r.status === "DRAFT" ? "Edit" : "View"}
                      </Button>
                    </Link>
                    {r.status !== "ARCHIVED" ? (
                      <Button
                        size="xs"
                        variant="ghost"
                        className="text-slate-500"
                        onClick={() => setArchiving(r)}
                      >
                        Archive
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <div className="p-4">
            <EmptyState
              title={`No rosters for ${formatDate(weekStart)} – ${formatDate(weekEnd)}`}
              description="Generate a draft for a department, review the conflicts, then publish it."
              action={
                <Button
                  onClick={() => {
                    setForm((f) => ({ ...f, weekStart }));
                    setOpen(true);
                  }}
                >
                  Generate draft
                </Button>
              }
              icon={<Icon name="layers" className="h-10 w-10" />}
            />
          </div>
        )}
      </Card>

      <Alert tone="slate" title="How publishing works">
        Drafts can be edited freely. Publishing snapshots the week, notifies
        employees and makes the roster the source of truth for attendance.
        Blocking conflicts (overlaps, insufficient rest, approved leave) must be
        resolved first; staffing warnings do not block.
      </Alert>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Generate roster draft"
        description="Existing draft cells for the week are replaced."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button loading={saving} onClick={generate}>
              Generate draft
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Department" required>
            <Select
              value={form.departmentId}
              onChange={(e) =>
                setForm({ ...form, departmentId: e.target.value })
              }
            >
              <option value="">Select a department</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.code})
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Week starting (Monday)"
            required
            hint="Any date in the week snaps to its Monday."
          >
            <Input
              type="date"
              value={form.weekStart}
              onChange={(e) => setForm({ ...form, weekStart: e.target.value })}
            />
          </Field>
          <Field label="Generation mode">
            <Select
              value={form.mode}
              onChange={(e) => setForm({ ...form, mode: e.target.value })}
            >
              {MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
          {form.mode === "SAME_SHIFT" ? (
            <Field label="Shift" required>
              <Select
                value={form.shiftId}
                onChange={(e) => setForm({ ...form, shiftId: e.target.value })}
              >
                <option value="">Use each employee&apos;s default shift</option>
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.name} ({s.startTime}–{s.endTime})
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label="Notes">
            <Textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Optional context for the team"
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(archiving)}
        onClose={() => setArchiving(null)}
        title="Archive this roster?"
        description="Archived rosters are read-only. Attendance already recorded keeps its schedule snapshot."
        footer={
          <>
            <Button variant="secondary" onClick={() => setArchiving(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={archive}>
              Archive
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          {archiving?.department?.name} ·{" "}
          {archiving ? formatRange(archiving.weekStart, archiving.weekEnd) : ""}
        </p>
      </Modal>
    </div>
  );
}
