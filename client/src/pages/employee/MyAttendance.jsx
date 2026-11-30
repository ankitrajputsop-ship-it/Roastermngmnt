import { useCallback, useEffect, useState } from "react";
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
  StatCard,
  Table,
  Textarea,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import StatusPill from "../../components/StatusPill";
import {
  addDays,
  formatDate,
  formatMinutes,
  formatTime,
  todayStr,
} from "../../lib/format";

const CORRECTION_TYPES = [
  { value: "BOTH", label: "Both punch in and punch out" },
  { value: "IN", label: "Punch in only" },
  { value: "OUT", label: "Punch out only" },
  { value: "MISSING_PUNCH_IN", label: "Missing punch in" },
  { value: "MISSING_PUNCH_OUT", label: "Missing punch out" },
];

const emptyForm = () => ({
  workDate: todayStr(),
  type: "BOTH",
  inTime: "",
  outTime: "",
  reason: "",
});

export default function MyAttendance() {
  const toast = useToast();
  const [from, setFrom] = useState(addDays(todayStr(), -29));
  const [to, setTo] = useState(todayStr());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get("/attendance/me", { from, to });
      setData(res);
    } catch (err) {
      toast.error("Could not load your attendance", apiError(err));
      setData(null);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const startCorrection = (row) => {
    setForm({
      workDate: row.workDate,
      type:
        row.firstInLabel && row.lastOutLabel
          ? "BOTH"
          : row.firstInLabel
            ? "MISSING_PUNCH_OUT"
            : "MISSING_PUNCH_IN",
      inTime: "",
      outTime: "",
      reason: "",
    });
    setOpen(true);
  };

  const submitCorrection = async () => {
    if (form.reason.trim().length < 10) {
      toast.warning(
        "Tell us a little more",
        "The reason needs at least 10 characters.",
      );
      return;
    }
    const payload = {
      workDate: form.workDate,
      type: form.type,
      reason: form.reason.trim(),
    };
    // Send wall-clock strings so the server evaluates them in the organisation timezone.
    if (form.inTime && ["IN", "BOTH", "MISSING_PUNCH_IN"].includes(form.type)) {
      payload.requestedInAt = `${form.workDate}T${form.inTime}`;
    }
    if (
      form.outTime &&
      ["OUT", "BOTH", "MISSING_PUNCH_OUT"].includes(form.type)
    ) {
      payload.requestedOutAt = `${form.workDate}T${form.outTime}`;
    }

    setSaving(true);
    try {
      await post("/attendance/corrections", payload);
      toast.success(
        "Correction submitted",
        "Your manager or HR will review it shortly.",
      );
      setOpen(false);
      setForm(emptyForm());
      load();
    } catch (err) {
      toast.error("Could not submit the correction", apiError(err));
    } finally {
      setSaving(false);
    }
  };

  const rows = data?.rows || [];
  const summary = data?.summary;
  const counts = summary?.counts || {};

  return (
    <div className="space-y-5">
      <PageHeader
        title="My attendance"
        subtitle="Every work date in the range, derived from your punches. Raise a correction when a punch is missing or wrong."
        actions={
          <Button variant="secondary" onClick={load}>
            <Icon name="refresh" className="h-4 w-4" /> Refresh
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Present"
          value={counts.PRESENT || 0}
          hint={`${counts.LATE || 0} late · ${counts.HALF_DAY || 0} half day`}
          tone="emerald"
          icon={<Icon name="check" className="h-5 w-5" />}
        />
        <StatCard
          label="Absent"
          value={counts.ABSENT || 0}
          hint={`${counts.WEEKLY_OFF || 0} weekly off · ${counts.HOLIDAY || 0} holiday`}
          tone="rose"
          icon={<Icon name="warning" className="h-5 w-5" />}
        />
        <StatCard
          label="Worked"
          value={formatMinutes(summary?.workedMinutes || 0)}
          hint={`${summary?.days || 0} day range`}
          tone="brand"
          icon={<Icon name="clock" className="h-5 w-5" />}
        />
        <StatCard
          label="Overtime"
          value={formatMinutes(summary?.overtimeMinutes || 0)}
          hint="Beyond the shift threshold"
          tone="violet"
          icon={<Icon name="spark" className="h-5 w-5" />}
        />
      </div>

      <Card>
        <div className="flex flex-wrap items-end gap-2 border-b border-slate-200 p-3">
          <Field label="From" className="w-full sm:w-40">
            <Input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              max={to}
            />
          </Field>
          <Field label="To" className="w-full sm:w-40">
            <Input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              min={from}
              max={todayStr()}
            />
          </Field>
          <div className="ml-auto flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setFrom(addDays(todayStr(), -6));
                setTo(todayStr());
              }}
            >
              Last 7 days
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setFrom(addDays(todayStr(), -29));
                setTo(todayStr());
              }}
            >
              Last 30 days
            </Button>
          </div>
        </div>

        {loading && !data ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="skeleton h-10" />
            ))}
          </div>
        ) : rows.length ? (
          <Table
            head={[
              "Work date",
              "Status",
              "Shift",
              "In → Out",
              "Sessions",
              "Worked",
              "Late",
              "",
            ]}
          >
            {rows.map((r) => (
              <tr key={r.workDate} className="row-hover">
                <td className="td">
                  <p className="text-sm font-medium text-slate-800">
                    {formatDate(r.workDate, { weekday: "short" })}
                  </p>
                  <p className="font-mono text-[10px] text-slate-400">
                    {r.workDate}
                  </p>
                </td>
                <td className="td">
                  {r.status ? (
                    <StatusPill kind="attendance" value={r.status} />
                  ) : (
                    <Badge tone="slate">No record</Badge>
                  )}
                  {r.hasCorrection ? (
                    <p className="mt-1 text-[10px] font-medium text-fuchsia-600">
                      Correction raised
                    </p>
                  ) : null}
                </td>
                <td className="td font-mono text-xs">{r.shift?.code || "—"}</td>
                <td className="td font-mono text-[11px] text-slate-600">
                  {r.firstInLabel || "—"} → {r.lastOutLabel || "—"}
                </td>
                <td className="td text-[11px] text-slate-500">
                  {(r.sessions || []).length
                    ? r.sessions.map((s, i) => (
                        <span
                          key={i}
                          className="mr-2 whitespace-nowrap font-mono"
                        >
                          {s.inLabel || "—"}→{s.outLabel || "open"}
                        </span>
                      ))
                    : "—"}
                </td>
                <td className="td font-mono text-xs">
                  {formatMinutes(r.workedMinutes || 0)}
                </td>
                <td className="td font-mono text-xs">
                  {r.lateMinutes ? (
                    <span className="text-amber-600">
                      {formatMinutes(r.lateMinutes)}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="td text-right">
                  {r.status &&
                  !r.hasCorrection &&
                  r.status !== "PENDING_CORRECTION" ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => startCorrection(r)}
                    >
                      <Icon name="edit" className="h-3.5 w-3.5" /> Correct
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <div className="p-4">
            <EmptyState
              icon={<Icon name="clock" className="h-10 w-10" />}
              title="No attendance in this range"
              description="Pick a wider range, or punch in from your dashboard."
            />
          </div>
        )}
      </Card>

      {summary ? (
        <p className="text-[11px] text-slate-500">
          Range {summary.days} day(s) · worked{" "}
          {formatMinutes(summary.workedMinutes)} · generated{" "}
          {formatTime(summary.generatedAt)}. Weekly offs and holidays are
          excluded from absence calculations.
        </p>
      ) : null}

      <Alert tone="slate" title="How corrections work">
        A correction never edits history silently: it captures the original
        punches, notifies your approver, and only rewrites the day once
        approved. You cannot have two corrections pending for the same date.
      </Alert>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Request an attendance correction"
        description={
          form.workDate ? formatDate(form.workDate, { weekday: "long" }) : ""
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitCorrection} loading={saving}>
              Submit request
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Work date">
              <Input
                type="date"
                value={form.workDate}
                max={todayStr()}
                onChange={(e) => setForm({ ...form, workDate: e.target.value })}
              />
            </Field>
            <Field label="What is wrong?">
              <Select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
              >
                {CORRECTION_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {["IN", "BOTH", "MISSING_PUNCH_IN"].includes(form.type) ? (
            <Field
              label="Correct punch-in time"
              hint="Leave blank if the punch-in is already correct."
            >
              <Input
                type="time"
                value={form.inTime}
                onChange={(e) => setForm({ ...form, inTime: e.target.value })}
              />
            </Field>
          ) : null}

          {["OUT", "BOTH", "MISSING_PUNCH_OUT"].includes(form.type) ? (
            <Field
              label="Correct punch-out time"
              hint="Leave blank if the punch-out is already correct."
            >
              <Input
                type="time"
                value={form.outTime}
                onChange={(e) => setForm({ ...form, outTime: e.target.value })}
              />
            </Field>
          ) : null}

          <Field
            label="Why does this need correcting?"
            hint="At least 10 characters. This is visible to your approver."
          >
            <Textarea
              rows={3}
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              placeholder="e.g. I punched in from the lobby kiosk but the device was offline until 09:20."
            />
          </Field>

          <p className="text-[11px] text-slate-400">
            A correction requires an existing attendance record for the date.
            Days with no record at all cannot be corrected this way.
          </p>
        </div>
      </Modal>
    </div>
  );
}
