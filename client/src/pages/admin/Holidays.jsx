import { useCallback, useEffect, useMemo, useState } from "react";
import { apiError, del, get, patch, post } from "../../lib/api";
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
  Table,
  Toggle,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import { DOW, MONTHS, formatDate, parseDate, todayStr } from "../../lib/format";

const TYPES = [
  { value: "PUBLIC", label: "Public holiday" },
  { value: "RESTRICTED", label: "Restricted" },
  { value: "OPTIONAL", label: "Optional" },
];

const EMPTY = { name: "", date: todayStr(), type: "PUBLIC", isPaid: true };

export default function Holidays() {
  const toast = useToast();
  const [year, setYear] = useState(Number(todayStr().slice(0, 4)));
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get("/holidays", { year });
      setRows(res || []);
    } catch (err) {
      toast.error("Could not load holidays", apiError(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year]);

  useEffect(() => {
    load();
  }, [load]);

  const grouped = useMemo(() => {
    const map = new Map();
    rows.forEach((h) => {
      const d = parseDate(h.date);
      const m = d ? d.getMonth() : 0;
      if (!map.has(m)) map.set(m, []);
      map.get(m).push(h);
    });
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [rows]);

  const startCreate = () => {
    setEditingId(null);
    setForm({ ...EMPTY, date: `${year}-01-01` });
    setOpen(true);
  };

  const startEdit = (h) => {
    setEditingId(h.id);
    setForm({ name: h.name, date: h.date, type: h.type, isPaid: h.isPaid });
    setOpen(true);
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body = {
        name: form.name,
        date: form.date,
        type: form.type,
        isPaid: form.isPaid,
      };
      if (editingId) {
        await patch(`/holidays/${editingId}`, body);
        toast.success("Holiday updated");
      } else {
        await post("/holidays", body);
        toast.success("Holiday added");
      }
      setOpen(false);
      load();
    } catch (err) {
      toast.error(
        editingId ? "Update failed" : "Could not add the holiday",
        apiError(err),
      );
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      await del(`/holidays/${confirm.id}`);
      toast.success("Holiday removed");
      setConfirm(null);
      load();
    } catch (err) {
      toast.error("Could not remove the holiday", apiError(err));
    }
  };

  const years = [year - 1, year, year + 1];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Holiday calendar"
        subtitle="Holidays are excluded from leave day counts and mark attendance as holiday unless someone actually worked."
        actions={
          <>
            <Select
              className="w-28"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
            <Button onClick={startCreate}>
              <Icon name="plus" className="h-4 w-4" /> Add holiday
            </Button>
          </>
        }
      />

      {loading && !rows.length ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="card h-20 animate-pulse" />
          ))}
        </div>
      ) : rows.length ? (
        <div className="space-y-4">
          {grouped.map(([month, items]) => (
            <Card key={month}>
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
                <h3 className="text-sm font-semibold text-slate-800">
                  {MONTHS[month]} {year}
                </h3>
                <Badge tone="slate">{items.length} day(s)</Badge>
              </div>
              <Table head={["Holiday", "Date", "Day", "Type", "Paid", ""]}>
                {items.map((h) => {
                  const d = parseDate(h.date);
                  return (
                    <tr key={h.id} className="row-hover">
                      <td className="td font-medium text-slate-800">
                        {h.name}
                      </td>
                      <td className="td text-xs">{formatDate(h.date)}</td>
                      <td className="td text-xs text-slate-500">
                        {d ? DOW[d.getDay()] : "—"}
                      </td>
                      <td className="td">
                        <Badge
                          tone={
                            h.type === "PUBLIC"
                              ? "violet"
                              : h.type === "RESTRICTED"
                                ? "amber"
                                : "slate"
                          }
                        >
                          {h.type}
                        </Badge>
                      </td>
                      <td className="td text-xs">
                        {h.isPaid ? "Paid" : "Unpaid"}
                      </td>
                      <td className="td text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => startEdit(h)}
                          >
                            Edit
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            className="text-rose-600 hover:bg-rose-50"
                            onClick={() => setConfirm(h)}
                          >
                            Remove
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </Table>
            </Card>
          ))}
        </div>
      ) : (
        <EmptyState
          title={`No holidays for ${year}`}
          description="Add public holidays so leave counts and attendance stay accurate."
          action={<Button onClick={startCreate}>Add the first holiday</Button>}
          icon={<Icon name="sun" className="h-10 w-10" />}
        />
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editingId ? "Edit holiday" : "Add holiday"}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button loading={saving} onClick={submit}>
              {editingId ? "Save changes" : "Add holiday"}
            </Button>
          </>
        }
      >
        <form onSubmit={submit} className="space-y-4">
          <Field label="Name" required>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Diwali"
              required
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date" required>
              <Input
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                required
              />
            </Field>
            <Field label="Type">
              <Select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
              >
                {TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Toggle
            checked={form.isPaid}
            onChange={(v) => setForm({ ...form, isPaid: v })}
            label="Paid holiday"
            description="Unpaid holidays do not count towards paid time."
          />
        </form>
      </Modal>

      <Modal
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        title="Remove this holiday?"
        description="Attendance already marked as holiday keeps its status; future expectations change."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={remove}>
              Remove
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          {confirm?.name} · {confirm ? formatDate(confirm.date) : ""}
        </p>
      </Modal>
    </div>
  );
}
