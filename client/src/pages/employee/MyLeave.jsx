import { useCallback, useEffect, useMemo, useState } from "react";
import { apiError, get, post } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  ProgressBar,
  Select,
  Table,
  Tabs,
  Textarea,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import StatusPill from "../../components/StatusPill";
import { formatRange, relativeTime, todayStr } from "../../lib/format";

const emptyForm = () => ({
  leaveTypeId: "",
  fromDate: todayStr(),
  toDate: todayStr(),
  isHalfDay: false,
  halfDaySession: "FIRST_HALF",
  reason: "",
});

export default function MyLeave() {
  const toast = useToast();
  const [tab, setTab] = useState("applications");

  const [types, setTypes] = useState([]);
  const [balances, setBalances] = useState([]);
  const [apps, setApps] = useState([]);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const [cancelling, setCancelling] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);

  const year = Number(todayStr().slice(0, 4));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [typeRes, balanceRes, appRes] = await Promise.all([
        get("/leave/types"),
        get("/leave/balances", { year }),
        get("/leave", { status: status || undefined, limit: 50 }),
      ]);
      setTypes(typeRes || []);
      setBalances(balanceRes || []);
      setApps(appRes?.rows || []);
    } catch (err) {
      toast.error("Could not load your leave data", apiError(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, year]);

  useEffect(() => {
    load();
  }, [load]);

  const selectedType = useMemo(
    () => types.find((t) => t.id === form.leaveTypeId) || null,
    [types, form.leaveTypeId],
  );

  const openApply = (leaveTypeId) => {
    setForm({ ...emptyForm(), leaveTypeId: leaveTypeId || types[0]?.id || "" });
    setOpen(true);
  };

  const submit = async () => {
    if (!form.leaveTypeId) {
      toast.warning("Choose a leave type first");
      return;
    }
    if (form.reason.trim().length < 10) {
      toast.warning("Add a reason", "The reason needs at least 10 characters.");
      return;
    }
    if (form.toDate < form.fromDate) {
      toast.warning(
        "Check the dates",
        "The end date cannot be before the start date.",
      );
      return;
    }

    setSaving(true);
    try {
      const res = await post("/leave", {
        leaveTypeId: form.leaveTypeId,
        fromDate: form.fromDate,
        toDate: form.toDate,
        isHalfDay: form.isHalfDay || undefined,
        halfDaySession: form.isHalfDay ? form.halfDaySession : undefined,
        reason: form.reason.trim(),
      });
      toast.success(
        "Application submitted",
        `${res.applicationNo || "Request"} · ${res.totalDays} working day(s). Your balance is reserved while it is pending.`,
      );
      setOpen(false);
      setForm(emptyForm());
      load();
    } catch (err) {
      toast.error("Could not submit the application", apiError(err));
    } finally {
      setSaving(false);
    }
  };

  const submitCancel = async () => {
    if (cancelReason.trim().length < 3) {
      toast.warning("Add a short reason", "At least 3 characters, please.");
      return;
    }
    setCancelBusy(true);
    try {
      await post(`/leave/${cancelling.id}/cancel`, {
        reason: cancelReason.trim(),
      });
      toast.success("Application cancelled");
      setCancelling(null);
      setCancelReason("");
      load();
    } catch (err) {
      toast.error("Could not cancel", apiError(err));
    } finally {
      setCancelBusy(false);
    }
  };

  const totalAvailable = balances.reduce(
    (sum, b) => sum + (b.available || 0),
    0,
  );
  const pendingCount = apps.filter((a) =>
    a.status.startsWith("PENDING"),
  ).length;

  const canCancel = (a) =>
    ["PENDING_MANAGER", "PENDING_ADMIN", "APPROVED"].includes(a.status) &&
    a.fromDate >= todayStr();

  return (
    <div className="space-y-5">
      <PageHeader
        title="My leave"
        subtitle="Balances are reserved on submission and committed only when HR gives the final approval."
        actions={
          <Button onClick={() => openApply()}>
            <Icon name="plus" className="h-4 w-4" /> Apply for leave
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Available this year
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {totalAvailable} day(s)
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Across all tracked leave types
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Pending requests
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {pendingCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Awaiting manager or HR</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Applications
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {apps.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">In the current filter</p>
        </Card>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          {
            value: "applications",
            label: "My applications",
            count: apps.length,
          },
          { value: "balances", label: "Balances" },
          { value: "types", label: "Leave types" },
        ]}
      />

      {tab === "applications" ? (
        <Card>
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
            <Select
              className="w-full sm:w-56"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">Any status</option>
              <option value="PENDING_MANAGER">With manager</option>
              <option value="PENDING_ADMIN">With HR</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED_MANAGER">Rejected (manager)</option>
              <option value="REJECTED_ADMIN">Rejected (HR)</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={load}
            >
              <Icon name="refresh" className="h-4 w-4" /> Refresh
            </Button>
          </div>

          {loading && !apps.length ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="skeleton h-10" />
              ))}
            </div>
          ) : apps.length ? (
            <Table
              head={[
                "Type",
                "Dates",
                "Days",
                "Status",
                "Submitted",
                "Approval",
                "",
              ]}
            >
              {apps.map((a) => {
                const step = (a.approvalSteps || []).find(
                  (s) => s.decision === "PENDING",
                );
                return (
                  <tr key={a.id} className="row-hover">
                    <td className="td">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{
                            backgroundColor: a.leaveType?.colour || "#6366f1",
                          }}
                        />
                        <span className="text-xs font-semibold text-slate-800">
                          {a.leaveType?.name}
                        </span>
                      </span>
                      <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                        {a.applicationNo}
                      </p>
                    </td>
                    <td className="td text-xs">
                      {formatRange(a.fromDate, a.toDate)}
                      {a.isHalfDay ? (
                        <span className="ml-1 text-[10px] uppercase text-slate-400">
                          {a.halfDaySession === "FIRST_HALF"
                            ? "1st half"
                            : "2nd half"}
                        </span>
                      ) : null}
                    </td>
                    <td className="td font-mono text-xs">{a.totalDays}</td>
                    <td className="td">
                      <StatusPill kind="leave" value={a.status} />
                    </td>
                    <td className="td text-[11px] text-slate-400">
                      {relativeTime(a.createdAt)}
                    </td>
                    <td className="td text-[11px] text-slate-500">
                      {step
                        ? `${step.role || "Approver"} · step ${step.step || ""}`
                        : a.status === "APPROVED"
                          ? "Completed"
                          : "—"}
                    </td>
                    <td className="td text-right">
                      {canCancel(a) ? (
                        <Button
                          size="xs"
                          variant="ghost"
                          className="text-rose-600 hover:bg-rose-50"
                          onClick={() => {
                            setCancelling(a);
                            setCancelReason("");
                          }}
                        >
                          Cancel
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </Table>
          ) : (
            <div className="p-4">
              <EmptyState
                icon={<Icon name="calendar" className="h-10 w-10" />}
                title="No applications yet"
                description="Apply for leave and it will appear here with its approval trail."
                action={
                  <Button onClick={() => openApply()}>Apply for leave</Button>
                }
              />
            </div>
          )}
        </Card>
      ) : null}

      {tab === "balances" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {balances.length ? (
            balances.map((b) => {
              const total =
                (b.allocated || 0) +
                (b.carriedForward || 0) +
                (b.adjusted || 0);
              const used = (b.used || 0) + (b.pending || 0);
              return (
                <Card key={b.id} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-800">
                        {b.leaveType?.name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {b.leaveType?.isPaid ? "Paid" : "Unpaid"} · {b.year}
                      </p>
                    </div>
                    <Badge
                      tone={
                        b.available <= 0
                          ? "rose"
                          : b.available <= 2
                            ? "amber"
                            : "emerald"
                      }
                    >
                      {b.available} left
                    </Badge>
                  </div>
                  <ProgressBar
                    className="mt-3"
                    value={total ? Math.round((used / total) * 100) : 0}
                    tone={
                      b.available <= 0
                        ? "rose"
                        : b.available <= 2
                          ? "amber"
                          : "emerald"
                    }
                  />
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Allocated</dt>
                      <dd className="font-mono font-semibold text-slate-700">
                        {b.allocated}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Carried</dt>
                      <dd className="font-mono font-semibold text-slate-700">
                        {b.carriedForward}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Used</dt>
                      <dd className="font-mono font-semibold text-slate-700">
                        {b.used}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Pending</dt>
                      <dd className="font-mono font-semibold text-amber-600">
                        {b.pending}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Adjusted</dt>
                      <dd className="font-mono font-semibold text-slate-700">
                        {b.adjusted}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Available</dt>
                      <dd className="font-mono font-semibold text-emerald-600">
                        {b.available}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-3">
                    <Button
                      size="xs"
                      variant="subtle"
                      onClick={() => openApply(b.leaveType?.id)}
                    >
                      <Icon name="plus" className="h-3 w-3" /> Apply
                    </Button>
                  </div>
                </Card>
              );
            })
          ) : (
            <div className="sm:col-span-2 xl:col-span-3">
              <EmptyState
                title="No tracked balances"
                description="Your leave types do not use balances, or none are assigned yet."
              />
            </div>
          )}
        </div>
      ) : null}

      {tab === "types" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {types.map((t) => (
            <Card key={t.id} className="p-4">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: t.colour || "#6366f1" }}
                />
                <p className="text-sm font-semibold text-slate-800">{t.name}</p>
                <span className="font-mono text-[10px] text-slate-400">
                  {t.code}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Badge tone={t.isPaid ? "emerald" : "slate"}>
                  {t.isPaid ? "Paid" : "Unpaid"}
                </Badge>
                {t.balanceTracked ? (
                  <Badge tone="brand">{t.annualAllocation} days / year</Badge>
                ) : (
                  <Badge tone="violet">No balance</Badge>
                )}
                {t.allowHalfDay ? (
                  <Badge tone="sky">Half day allowed</Badge>
                ) : null}
                {t.requiresDocument ? (
                  <Badge tone="amber">Document needed</Badge>
                ) : null}
              </div>
              <ul className="mt-3 space-y-1 text-[11px] text-slate-600">
                <li>Maximum {t.maxDaysPerRequest} day(s) per request</li>
                <li>Apply at least {t.minNoticeDays} day(s) ahead</li>
                {t.maxBackdateDays ? (
                  <li>Backdating allowed up to {t.maxBackdateDays} day(s)</li>
                ) : (
                  <li>No backdated requests</li>
                )}
                <li>
                  {t.excludeWeeklyOffs
                    ? "Weekly offs excluded"
                    : "Weekly offs counted"}
                </li>
                <li>
                  {t.excludeHolidays ? "Holidays excluded" : "Holidays counted"}
                </li>
              </ul>
              <Button
                size="xs"
                variant="subtle"
                className="mt-3"
                onClick={() => openApply(t.id)}
              >
                <Icon name="plus" className="h-3 w-3" /> Apply
              </Button>
            </Card>
          ))}
        </div>
      ) : null}

      {/* --------------------------------------------------------------- apply modal */}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Apply for leave"
        description="Working days are calculated automatically; weekends and holidays are excluded where the policy allows."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submit} loading={saving}>
              Submit application
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Leave type" required>
            <Select
              value={form.leaveTypeId}
              onChange={(e) =>
                setForm({ ...form, leaveTypeId: e.target.value })
              }
            >
              <option value="">Choose a type…</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>

          {selectedType ? (
            <div className="rounded-lg bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
              {selectedType.minNoticeDays > 0
                ? `This type needs at least ${selectedType.minNoticeDays} day(s) notice. `
                : "No notice period for this type. "}
              Maximum {selectedType.maxDaysPerRequest} day(s) per request
              {selectedType.requiresDocument
                ? " · supporting document required"
                : ""}
              .
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From" required>
              <Input
                type="date"
                value={form.fromDate}
                onChange={(e) =>
                  setForm({
                    ...form,
                    fromDate: e.target.value,
                    toDate:
                      form.toDate < e.target.value
                        ? e.target.value
                        : form.toDate,
                  })
                }
              />
            </Field>
            <Field label="To" required>
              <Input
                type="date"
                value={form.toDate}
                min={form.fromDate}
                onChange={(e) => setForm({ ...form, toDate: e.target.value })}
              />
            </Field>
          </div>

          {selectedType?.allowHalfDay ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Half day?" hint="Only for single-day requests.">
                <Select
                  value={form.isHalfDay ? "yes" : "no"}
                  onChange={(e) =>
                    setForm({ ...form, isHalfDay: e.target.value === "yes" })
                  }
                >
                  <option value="no">Full day</option>
                  <option value="yes">Half day</option>
                </Select>
              </Field>
              {form.isHalfDay ? (
                <Field label="Which half?">
                  <Select
                    value={form.halfDaySession}
                    onChange={(e) =>
                      setForm({ ...form, halfDaySession: e.target.value })
                    }
                  >
                    <option value="FIRST_HALF">First half</option>
                    <option value="SECOND_HALF">Second half</option>
                  </Select>
                </Field>
              ) : null}
            </div>
          ) : null}

          <Field
            label="Reason"
            required
            hint="At least 10 characters. Visible to your approvers."
          >
            <Textarea
              rows={3}
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              placeholder="e.g. Family function out of town; travelling back on Monday morning."
            />
          </Field>

          <Alert tone="slate" title="Two-step approval">
            Your reporting manager decides first, then HR. The requested days
            are reserved from your balance immediately and only committed on
            final approval.
          </Alert>
        </div>
      </Modal>

      {/* -------------------------------------------------------------- cancel modal */}
      <Modal
        open={Boolean(cancelling)}
        onClose={() => setCancelling(null)}
        title="Cancel this application"
        description={
          cancelling
            ? `${cancelling.applicationNo} · ${formatRange(cancelling.fromDate, cancelling.toDate)}`
            : ""
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelling(null)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              loading={cancelBusy}
              onClick={submitCancel}
            >
              Cancel application
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-600">
            Cancelling frees the reserved balance. Approved leave that already
            started cannot be cancelled here — talk to HR instead.
          </p>
          <Field label="Reason" required>
            <Textarea
              rows={2}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
