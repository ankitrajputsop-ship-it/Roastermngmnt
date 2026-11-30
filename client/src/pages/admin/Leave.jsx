import { useCallback, useEffect, useState } from "react";
import { apiError, get, patch, post } from "../../lib/api";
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
  Pagination,
  Select,
  Table,
  Tabs,
  Textarea,
  Toggle,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import StatusPill from "../../components/StatusPill";
import {
  formatDate,
  formatRange,
  relativeTime,
  todayStr,
} from "../../lib/format";

const DECISION_TONE = {
  APPROVED: "emerald",
  REJECTED: "rose",
  SKIPPED: "slate",
  PENDING: "amber",
};

export default function LeaveAdmin() {
  const toast = useToast();
  const [tab, setTab] = useState("inbox");

  const [inbox, setInbox] = useState({
    rows: [],
    total: 0,
    page: 1,
    limit: 20,
  });
  const [inboxLoading, setInboxLoading] = useState(true);

  const [apps, setApps] = useState({
    rows: [],
    total: 0,
    page: 1,
    limit: 20,
    totalPages: 1,
  });
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [appsLoading, setAppsLoading] = useState(true);

  const [types, setTypes] = useState([]);
  const [typesLoading, setTypesLoading] = useState(true);
  const [editingType, setEditingType] = useState(null);
  const [typeSaving, setTypeSaving] = useState(false);

  const [people, setPeople] = useState([]);
  const [balances, setBalances] = useState([]);
  const [balanceEmployee, setBalanceEmployee] = useState("");
  const [year, setYear] = useState(Number(todayStr().slice(0, 4)));
  const [balancesLoading, setBalancesLoading] = useState(false);
  const [adjust, setAdjust] = useState(null);
  const [adjustSaving, setAdjustSaving] = useState(false);

  const [deciding, setDeciding] = useState(null);
  const [decision, setDecision] = useState("APPROVE");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  const loadInbox = useCallback(async () => {
    setInboxLoading(true);
    try {
      const res = await get("/leave/inbox", { limit: 50 });
      setInbox(res || { rows: [], total: 0 });
    } catch (err) {
      toast.error("Could not load the approval inbox", apiError(err));
    } finally {
      setInboxLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadApps = useCallback(async () => {
    setAppsLoading(true);
    try {
      const res = await get("/leave", {
        status: status || undefined,
        page,
        limit: 20,
      });
      setApps(res || { rows: [], total: 0, page: 1, limit: 20, totalPages: 1 });
    } catch (err) {
      toast.error("Could not load applications", apiError(err));
    } finally {
      setAppsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, page]);

  const loadTypes = useCallback(async () => {
    setTypesLoading(true);
    try {
      const res = await get("/leave/types");
      setTypes(res || []);
    } catch (err) {
      toast.error("Could not load leave types", apiError(err));
    } finally {
      setTypesLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadBalances = useCallback(async () => {
    if (!balanceEmployee) return;
    setBalancesLoading(true);
    try {
      const res = await get(`/leave/balances/${balanceEmployee}`, { year });
      setBalances(res || []);
    } catch (err) {
      toast.error("Could not load balances", apiError(err));
    } finally {
      setBalancesLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balanceEmployee, year]);

  useEffect(() => {
    if (tab === "inbox") loadInbox();
    if (tab === "all") loadApps();
    if (tab === "types") loadTypes();
  }, [tab, loadInbox, loadApps, loadTypes]);

  useEffect(() => {
    get("/employees/options")
      .then((res) => {
        setPeople(res || []);
        if ((res || []).length && !balanceEmployee)
          setBalanceEmployee(String(res[0].id));
      })
      .catch(() => setPeople([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (tab === "balances") loadBalances();
  }, [tab, loadBalances]);

  const submitDecision = async (finalDecision = decision) => {
    setBusy(true);
    try {
      const res = await post(`/leave/${deciding.id}/decide`, {
        decision: finalDecision,
        comment: comment || undefined,
      });
      toast.success(
        `Application ${finalDecision === "APPROVE" ? "approved" : "rejected"}`,
        res.status ? `New status: ${res.status.replace(/_/g, " ")}` : undefined,
      );
      setDeciding(null);
      setComment("");
      if (tab === "inbox") loadInbox();
      else loadApps();
    } catch (err) {
      toast.error("Could not record the decision", apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const saveType = async () => {
    setTypeSaving(true);
    try {
      const updated = await patch(`/leave/types/${editingType.id}`, {
        name: editingType.name,
        annualAllocation: Number(editingType.annualAllocation),
        maxDaysPerRequest: Number(editingType.maxDaysPerRequest),
        minNoticeDays: Number(editingType.minNoticeDays),
        maxBackdateDays: Number(editingType.maxBackdateDays),
        requiresDocument: editingType.requiresDocument,
        allowHalfDay: editingType.allowHalfDay,
        status: editingType.status,
      });
      setTypes((prev) =>
        prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)),
      );
      setEditingType(null);
      toast.success("Leave type updated");
    } catch (err) {
      toast.error("Update failed", apiError(err));
    } finally {
      setTypeSaving(false);
    }
  };

  const submitAdjust = async () => {
    setAdjustSaving(true);
    try {
      await post("/leave/balances/adjust", {
        employeeId: balanceEmployee,
        leaveTypeId: adjust.leaveTypeId,
        year,
        delta: Number(adjust.delta),
        reason: adjust.reason,
      });
      toast.success("Balance adjusted");
      setAdjust(null);
      loadBalances();
    } catch (err) {
      toast.error("Adjustment failed", apiError(err));
    } finally {
      setAdjustSaving(false);
    }
  };

  const renderRow = (a, withAction) => (
    <tr key={a.id} className="row-hover">
      <td className="td">
        <p className="font-semibold text-slate-800">
          {a.employee?.name || "—"}
        </p>
        <p className="text-[11px] text-slate-500">
          {a.employee?.employeeCode} · {a.department?.name || "—"}
        </p>
      </td>
      <td className="td">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: a.leaveType?.colour || "#6366f1" }}
          />
          <span className="text-xs font-medium">
            {a.leaveType?.name || "—"}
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
            {a.halfDaySession === "FIRST_HALF" ? "1st half" : "2nd half"}
          </span>
        ) : null}
      </td>
      <td className="td font-mono text-xs">{a.totalDays}</td>
      <td
        className="td max-w-[12rem] truncate text-xs text-slate-600"
        title={a.reason}
      >
        {a.reason}
      </td>
      <td className="td">
        <StatusPill kind="leave" value={a.status} />
      </td>
      <td className="td text-[11px] text-slate-400">
        {relativeTime(a.createdAt)}
      </td>
      {withAction ? (
        <td className="td text-right">
          {["PENDING_MANAGER", "PENDING_ADMIN"].includes(a.status) ? (
            <Button
              size="xs"
              variant="secondary"
              onClick={() => {
                setDeciding(a);
                setDecision("APPROVE");
                setComment("");
              }}
            >
              Review
            </Button>
          ) : (
            <Button size="xs" variant="ghost" onClick={() => setDeciding(a)}>
              Details
            </Button>
          )}
        </td>
      ) : null}
    </tr>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Leave management"
        subtitle="Manager approval first, then HR. Balances are reserved on submission and committed on final approval."
        actions={
          <Button
            variant="secondary"
            onClick={() =>
              tab === "inbox"
                ? loadInbox()
                : tab === "all"
                  ? loadApps()
                  : loadTypes()
            }
          >
            <Icon name="refresh" className="h-4 w-4" /> Refresh
          </Button>
        }
      />

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          {
            value: "inbox",
            label: "Approval inbox",
            count: inbox.total || undefined,
          },
          { value: "all", label: "All applications" },
          { value: "types", label: "Leave types" },
          { value: "balances", label: "Balances" },
        ]}
      />

      {tab === "inbox" ? (
        <Card>
          {inboxLoading && !inbox.rows.length ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="skeleton h-12" />
              ))}
            </div>
          ) : inbox.rows.length ? (
            <Table
              head={[
                "Employee",
                "Leave type",
                "Dates",
                "Days",
                "Reason",
                "Status",
                "Applied",
                "",
              ]}
            >
              {inbox.rows.map((a) => renderRow(a, true))}
            </Table>
          ) : (
            <div className="p-4">
              <EmptyState
                title="Your inbox is clear"
                description="Nothing is waiting for your decision right now."
                icon={<Icon name="check" className="h-10 w-10" />}
              />
            </div>
          )}
        </Card>
      ) : null}

      {tab === "all" ? (
        <Card>
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
            <Select
              className="w-full sm:w-56"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              <option value="PENDING_MANAGER">With manager</option>
              <option value="PENDING_ADMIN">With admin</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED_MANAGER">Rejected (manager)</option>
              <option value="REJECTED_ADMIN">Rejected (admin)</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
            <span className="ml-auto text-xs font-medium text-slate-500">
              {apps.total} application(s)
            </span>
          </div>
          {appsLoading && !apps.rows.length ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="skeleton h-12" />
              ))}
            </div>
          ) : apps.rows.length ? (
            <>
              <Table
                head={[
                  "Employee",
                  "Leave type",
                  "Dates",
                  "Days",
                  "Reason",
                  "Status",
                  "Applied",
                  "",
                ]}
              >
                {apps.rows.map((a) => renderRow(a, true))}
              </Table>
              <Pagination
                page={apps.page}
                totalPages={apps.totalPages}
                total={apps.total}
                limit={apps.limit}
                onChange={setPage}
              />
            </>
          ) : (
            <div className="p-4">
              <EmptyState
                title="No applications"
                description="Nothing matches this status filter."
              />
            </div>
          )}
        </Card>
      ) : null}

      {tab === "types" ? (
        <Card>
          <div className="border-b border-slate-200 px-4 py-3">
            <p className="text-xs text-slate-500">
              Policy per leave type. Allocation changes apply to new balance
              records; use a balance adjustment to correct an existing year.
            </p>
          </div>
          {typesLoading && !types.length ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="skeleton h-10" />
              ))}
            </div>
          ) : (
            <Table
              head={[
                "Type",
                "Paid",
                "Allocation",
                "Max / request",
                "Notice",
                "Backdate",
                "Half day",
                "Document",
                "Status",
                "",
              ]}
            >
              {types.map((t) => (
                <tr key={t.id} className="row-hover">
                  <td className="td">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: t.colour || "#6366f1" }}
                      />
                      <span className="font-semibold text-slate-800">
                        {t.name}
                      </span>
                    </span>
                    <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                      {t.code}
                    </p>
                  </td>
                  <td className="td">
                    <Badge tone={t.isPaid ? "emerald" : "slate"}>
                      {t.isPaid ? "Paid" : "Unpaid"}
                    </Badge>
                  </td>
                  <td className="td font-mono text-xs">{t.annualAllocation}</td>
                  <td className="td font-mono text-xs">
                    {t.maxDaysPerRequest}
                  </td>
                  <td className="td font-mono text-xs">{t.minNoticeDays}d</td>
                  <td className="td font-mono text-xs">{t.maxBackdateDays}d</td>
                  <td className="td text-xs">
                    {t.allowHalfDay ? "Yes" : "No"}
                  </td>
                  <td className="td text-xs">
                    {t.requiresDocument
                      ? `After ${t.requiresDocumentAfterDays}d`
                      : "No"}
                  </td>
                  <td className="td">
                    <Badge
                      tone={t.status === "ACTIVE" ? "emerald" : "slate"}
                      dot
                    >
                      {t.status}
                    </Badge>
                  </td>
                  <td className="td text-right">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setEditingType({ ...t })}
                    >
                      Edit
                    </Button>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      ) : null}

      {tab === "balances" ? (
        <Card>
          <div className="flex flex-wrap items-end gap-2 border-b border-slate-200 p-3">
            <Field label="Employee" className="w-full sm:w-72">
              <Select
                value={balanceEmployee}
                onChange={(e) => setBalanceEmployee(e.target.value)}
              >
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.employeeCode} · {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Year" className="w-28">
              <Input
                type="number"
                value={year}
                min={2000}
                max={2100}
                onChange={(e) => setYear(Number(e.target.value))}
              />
            </Field>
            <Button
              variant="secondary"
              onClick={loadBalances}
              loading={balancesLoading}
            >
              Load
            </Button>
          </div>

          {balances.length ? (
            <Table
              head={[
                "Leave type",
                "Allocated",
                "Carried",
                "Adjusted",
                "Used",
                "Pending",
                "Available",
                "",
              ]}
            >
              {balances.map((b) => (
                <tr key={b.id} className="row-hover">
                  <td className="td font-medium text-slate-800">
                    {b.leaveType?.name || "—"}
                  </td>
                  <td className="td font-mono text-xs">{b.allocated}</td>
                  <td className="td font-mono text-xs">{b.carriedForward}</td>
                  <td className="td font-mono text-xs">{b.adjusted}</td>
                  <td className="td font-mono text-xs">{b.used}</td>
                  <td className="td font-mono text-xs">{b.pending}</td>
                  <td className="td">
                    <Badge tone={b.available > 0 ? "emerald" : "rose"}>
                      {b.available}
                    </Badge>
                  </td>
                  <td className="td text-right">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() =>
                        setAdjust({
                          leaveTypeId: b.leaveType?.id,
                          label: b.leaveType?.name,
                          delta: 0,
                          reason: "",
                        })
                      }
                    >
                      Adjust
                    </Button>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <div className="p-4">
              <EmptyState
                title="No balance records"
                description="Choose an employee and year to load their balances."
              />
            </div>
          )}
        </Card>
      ) : null}

      {/* ------------------------------------------------------- decision modal */}
      <Modal
        open={Boolean(deciding)}
        onClose={() => setDeciding(null)}
        title="Leave application"
        description={
          deciding
            ? `${deciding.applicationNo} · ${deciding.employee?.name}`
            : ""
        }
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeciding(null)}>
              Close
            </Button>
            {deciding &&
            ["PENDING_MANAGER", "PENDING_ADMIN"].includes(deciding.status) ? (
              <>
                <Button
                  variant="danger"
                  loading={busy}
                  onClick={() => submitDecision("REJECT")}
                >
                  Reject
                </Button>
                <Button
                  variant="success"
                  loading={busy}
                  onClick={() => submitDecision("APPROVE")}
                >
                  Approve
                </Button>
              </>
            ) : null}
          </>
        }
      >
        {deciding ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Leave type
                </p>
                <p className="mt-0.5 text-sm font-semibold text-slate-800">
                  {deciding.leaveType?.name}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Dates
                </p>
                <p className="mt-0.5 text-sm font-semibold text-slate-800">
                  {formatRange(deciding.fromDate, deciding.toDate)}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Days
                </p>
                <p className="mt-0.5 text-sm font-semibold text-slate-800">
                  {deciding.totalDays}
                </p>
              </div>
            </div>

            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Reason
              </p>
              <p className="mt-1 whitespace-pre-line text-sm text-slate-700">
                {deciding.reason}
              </p>
            </div>

            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Approval trail
              </p>
              <ol className="mt-2 space-y-2">
                {(deciding.approvalSteps || []).map((s, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2 rounded-lg border border-slate-200 p-2.5"
                  >
                    <Badge tone={DECISION_TONE[s.decision] || "slate"}>
                      {s.decision || "PENDING"}
                    </Badge>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-slate-700">
                        Step {s.step ?? i + 1} ·{" "}
                        {s.role || (i === 0 ? "Manager" : "Administrator")}
                      </p>
                      {s.comment ? (
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {s.comment}
                        </p>
                      ) : null}
                      {s.decidedAt ? (
                        <p className="mt-0.5 text-[10px] text-slate-400">
                          {formatDate(s.decidedAt)}
                        </p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <Field
              label="Comment"
              hint="Optional, but helpful for the employee."
            >
              <Textarea
                rows={2}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            </Field>
            {deciding.status === "APPROVED" ? (
              <Alert tone="emerald" title="Fully approved">
                Balances are committed and attendance is backfilled for these
                dates.
              </Alert>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* ----------------------------------------------------------- type modal */}
      <Modal
        open={Boolean(editingType)}
        onClose={() => setEditingType(null)}
        title={editingType ? `Edit ${editingType.name}` : ""}
        description="Policy changes affect future requests only."
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditingType(null)}>
              Cancel
            </Button>
            <Button loading={typeSaving} onClick={saveType}>
              Save
            </Button>
          </>
        }
      >
        {editingType ? (
          <div className="space-y-3">
            <Field label="Name">
              <Input
                value={editingType.name}
                onChange={(e) =>
                  setEditingType({ ...editingType, name: e.target.value })
                }
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Annual allocation (days)">
                <Input
                  type="number"
                  value={editingType.annualAllocation}
                  onChange={(e) =>
                    setEditingType({
                      ...editingType,
                      annualAllocation: e.target.value,
                    })
                  }
                />
              </Field>
              <Field label="Max days per request">
                <Input
                  type="number"
                  value={editingType.maxDaysPerRequest}
                  onChange={(e) =>
                    setEditingType({
                      ...editingType,
                      maxDaysPerRequest: e.target.value,
                    })
                  }
                />
              </Field>
              <Field label="Minimum notice (days)">
                <Input
                  type="number"
                  value={editingType.minNoticeDays}
                  onChange={(e) =>
                    setEditingType({
                      ...editingType,
                      minNoticeDays: e.target.value,
                    })
                  }
                />
              </Field>
              <Field label="Max backdate (days)">
                <Input
                  type="number"
                  value={editingType.maxBackdateDays}
                  onChange={(e) =>
                    setEditingType({
                      ...editingType,
                      maxBackdateDays: e.target.value,
                    })
                  }
                />
              </Field>
            </div>
            <Toggle
              checked={editingType.allowHalfDay}
              onChange={(v) =>
                setEditingType({ ...editingType, allowHalfDay: v })
              }
              label="Allow half days"
            />
            <Toggle
              checked={editingType.requiresDocument}
              onChange={(v) =>
                setEditingType({ ...editingType, requiresDocument: v })
              }
              label="Require a supporting document"
            />
            <Toggle
              checked={editingType.status === "ACTIVE"}
              onChange={(v) =>
                setEditingType({
                  ...editingType,
                  status: v ? "ACTIVE" : "INACTIVE",
                })
              }
              label="Active"
              description="Inactive types cannot be selected on new applications."
            />
          </div>
        ) : null}
      </Modal>

      {/* --------------------------------------------------------- adjust modal */}
      <Modal
        open={Boolean(adjust)}
        onClose={() => setAdjust(null)}
        title={adjust ? `Adjust ${adjust.label}` : ""}
        description="Positive values add days, negative values deduct. Adjustments are audit logged."
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdjust(null)}>
              Cancel
            </Button>
            <Button
              loading={adjustSaving}
              onClick={submitAdjust}
              disabled={!adjust?.delta || !adjust?.reason}
            >
              Apply adjustment
            </Button>
          </>
        }
      >
        {adjust ? (
          <div className="space-y-3">
            <Field label="Days (use a negative number to deduct)" required>
              <Input
                type="number"
                step="0.5"
                value={adjust.delta}
                onChange={(e) =>
                  setAdjust({ ...adjust, delta: e.target.value })
                }
              />
            </Field>
            <Field label="Reason" required>
              <Textarea
                rows={2}
                value={adjust.reason}
                onChange={(e) =>
                  setAdjust({ ...adjust, reason: e.target.value })
                }
              />
            </Field>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
