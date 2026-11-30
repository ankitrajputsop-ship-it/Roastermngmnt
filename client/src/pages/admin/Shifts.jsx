import { useCallback, useEffect, useState } from "react";
import { apiError, get, patch, post } from "../../lib/api";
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
  Select,
  Toggle,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import { formatMinutes } from "../../lib/format";

const EMPTY = {
  name: "",
  code: "",
  startTime: "09:00",
  endTime: "18:00",
  breakMinutes: 30,
  graceMinutes: 10,
  minStaffing: 1,
  maxStaffing: 0,
  colour: "#6366f1",
};

const SWATCHES = [
  "#6366f1",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#14b8a6",
  "#64748b",
];

export default function Shifts() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get("/shifts", { status: status || undefined });
      setRows(res || []);
    } catch (err) {
      toast.error("Could not load shifts", apiError(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  useEffect(() => {
    load();
  }, [load]);

  const startCreate = () => {
    setEditingId(null);
    setForm(EMPTY);
    setOpen(true);
  };

  const startEdit = (s) => {
    setEditingId(s.id);
    setForm({
      name: s.name,
      code: s.code,
      startTime: s.startTime,
      endTime: s.endTime,
      breakMinutes: s.breakMinutes ?? 0,
      graceMinutes: s.graceMinutes ?? 0,
      minStaffing: s.minStaffing ?? 0,
      maxStaffing: s.maxStaffing ?? 0,
      colour: s.colour || "#6366f1",
    });
    setOpen(true);
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body = {
        ...form,
        breakMinutes: Number(form.breakMinutes) || 0,
        graceMinutes: Number(form.graceMinutes) || 0,
        minStaffing: Number(form.minStaffing) || 0,
        maxStaffing: Number(form.maxStaffing) || 0,
      };
      if (editingId) {
        await patch(`/shifts/${editingId}`, body);
        toast.success(
          "Shift updated",
          "Existing attendance keeps its original timings.",
        );
      } else {
        await post("/shifts", body);
        toast.success("Shift created");
      }
      setOpen(false);
      load();
    } catch (err) {
      toast.error(
        editingId ? "Update failed" : "Could not create shift",
        apiError(err),
      );
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async () => {
    const next = confirm.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    try {
      await patch(`/shifts/${confirm.id}/status`, { status: next });
      toast.success(
        next === "ACTIVE" ? "Shift activated" : "Shift deactivated",
      );
      setConfirm(null);
      load();
    } catch (err) {
      toast.error("Could not change status", apiError(err));
    }
  };

  const crossesMidnight = form.endTime <= form.startTime;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Shifts"
        subtitle="Shift templates used by rosters. A shift ending before it starts is a night shift that crosses midnight."
        actions={
          <>
            <Select
              className="w-40"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </Select>
            <Button onClick={startCreate}>
              <Icon name="plus" className="h-4 w-4" /> New shift
            </Button>
          </>
        }
      />

      {loading && !rows.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="card h-44 animate-pulse" />
          ))}
        </div>
      ) : rows.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((s) => (
            <Card key={s.id} className="overflow-hidden">
              <div
                className="h-1.5 w-full"
                style={{ backgroundColor: s.colour || "#6366f1" }}
              />
              <div className="p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold text-white">
                        {s.code}
                      </span>
                      <Badge
                        tone={s.status === "ACTIVE" ? "emerald" : "slate"}
                        dot
                      >
                        {s.status === "ACTIVE" ? "Active" : "Inactive"}
                      </Badge>
                      {s.crossesMidnight ? (
                        <Badge tone="sky">Night</Badge>
                      ) : null}
                    </div>
                    <p className="mt-2 truncate text-base font-bold text-slate-900">
                      {s.name}
                    </p>
                    <p className="mt-0.5 font-mono text-sm text-slate-600">
                      {s.startTime} – {s.endTime}
                      {s.crossesMidnight ? (
                        <span className="ml-1 text-[10px] uppercase text-slate-400">
                          next day
                        </span>
                      ) : null}
                    </p>
                  </div>
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div>
                    <dt className="font-semibold uppercase tracking-wide text-slate-400">
                      Paid hours
                    </dt>
                    <dd className="font-mono text-slate-700">
                      {formatMinutes(s.paidMinutes)}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold uppercase tracking-wide text-slate-400">
                      Break
                    </dt>
                    <dd className="font-mono text-slate-700">
                      {formatMinutes(s.breakMinutes)}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold uppercase tracking-wide text-slate-400">
                      Grace
                    </dt>
                    <dd className="font-mono text-slate-700">
                      {formatMinutes(s.graceMinutes)}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold uppercase tracking-wide text-slate-400">
                      Staffing
                    </dt>
                    <dd className="font-mono text-slate-700">
                      {s.minStaffing || 0}–{s.maxStaffing || "∞"}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => startEdit(s)}
                  >
                    <Icon name="edit" className="h-3.5 w-3.5" /> Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className={
                      s.status === "ACTIVE"
                        ? "text-rose-600 hover:bg-rose-50"
                        : ""
                    }
                    onClick={() => setConfirm(s)}
                  >
                    {s.status === "ACTIVE" ? "Deactivate" : "Activate"}
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <EmptyState
          title="No shifts configured"
          description="Create the morning, evening and night shifts your operation runs on."
          action={<Button onClick={startCreate}>Create a shift</Button>}
          icon={<Icon name="clock" className="h-10 w-10" />}
        />
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editingId ? "Edit shift" : "New shift"}
        description="Times are local to the organisation timezone."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button loading={saving} onClick={submit}>
              {editingId ? "Save changes" : "Create shift"}
            </Button>
          </>
        }
      >
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
            <Field label="Name" required>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Morning"
                required
              />
            </Field>
            <Field label="Code" required>
              <Input
                value={form.code}
                onChange={(e) =>
                  setForm({ ...form, code: e.target.value.toUpperCase() })
                }
                maxLength={5}
                placeholder="A"
                required
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Start time" required>
              <Input
                type="time"
                value={form.startTime}
                onChange={(e) =>
                  setForm({ ...form, startTime: e.target.value })
                }
                required
              />
            </Field>
            <Field
              label="End time"
              required
              hint={
                crossesMidnight
                  ? "Crosses midnight — ends the next day."
                  : undefined
              }
            >
              <Input
                type="time"
                value={form.endTime}
                onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                required
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Break (minutes)">
              <Input
                type="number"
                min={0}
                max={240}
                value={form.breakMinutes}
                onChange={(e) =>
                  setForm({ ...form, breakMinutes: e.target.value })
                }
              />
            </Field>
            <Field
              label="Grace (minutes)"
              hint="Late is counted after this grace window."
            >
              <Input
                type="number"
                min={0}
                max={120}
                value={form.graceMinutes}
                onChange={(e) =>
                  setForm({ ...form, graceMinutes: e.target.value })
                }
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Minimum staffing"
              hint="Rosters warn below this level."
            >
              <Input
                type="number"
                min={0}
                max={500}
                value={form.minStaffing}
                onChange={(e) =>
                  setForm({ ...form, minStaffing: e.target.value })
                }
              />
            </Field>
            <Field label="Maximum staffing" hint="0 means unlimited.">
              <Input
                type="number"
                min={0}
                max={500}
                value={form.maxStaffing}
                onChange={(e) =>
                  setForm({ ...form, maxStaffing: e.target.value })
                }
              />
            </Field>
          </div>

          <div>
            <p className="label">Colour</p>
            <div className="flex flex-wrap items-center gap-2">
              {SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setForm({ ...form, colour: c })}
                  className={`h-7 w-7 rounded-full ring-2 ring-offset-2 transition ${form.colour === c ? "ring-slate-900" : "ring-transparent"}`}
                  style={{ backgroundColor: c }}
                  aria-label={`Use colour ${c}`}
                />
              ))}
              <input
                type="color"
                value={form.colour}
                onChange={(e) => setForm({ ...form, colour: e.target.value })}
                className="h-7 w-10 cursor-pointer rounded border border-slate-300 bg-white"
                aria-label="Custom colour"
              />
            </div>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        title={
          confirm?.status === "ACTIVE" ? "Deactivate shift?" : "Activate shift?"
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
          A shift cannot be deactivated while a current or upcoming roster still
          uses it.
        </p>
      </Modal>
    </div>
  );
}
