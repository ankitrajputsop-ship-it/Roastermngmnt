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
  Modal,
  PageHeader,
  Pagination,
  Select,
  Table,
  Tabs,
  Textarea,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import StatusPill from "../../components/StatusPill";
import { formatDate, formatRange, relativeTime } from "../../lib/format";

const DECISION_TONE = {
  APPROVED: "emerald",
  REJECTED: "rose",
  SKIPPED: "slate",
  PENDING: "amber",
};

const STATUSES = [
  "PENDING_MANAGER",
  "PENDING_ADMIN",
  "APPROVED",
  "REJECTED_MANAGER",
  "REJECTED_ADMIN",
  "CANCELLED",
];

export default function TeamLeave() {
  const toast = useToast();
  const [tab, setTab] = useState("inbox");

  const [inbox, setInbox] = useState({ rows: [], total: 0 });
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

  const [deciding, setDeciding] = useState(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  const loadInbox = useCallback(async () => {
    setInboxLoading(true);
    try {
      const res = await get("/leave/inbox", { limit: 50 });
      setInbox({ rows: res?.rows || [], total: res?.total || 0 });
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
      toast.error("Could not load leave applications", apiError(err));
    } finally {
      setAppsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, page]);

  useEffect(() => {
    if (tab === "inbox") loadInbox();
    if (tab === "all") loadApps();
  }, [tab, loadInbox, loadApps]);

  const submitDecision = async (finalDecision) => {
    setBusy(true);
    try {
      const res = await post(`/leave/${deciding.id}/decide`, {
        decision: finalDecision,
        comment: comment || undefined,
      });
      toast.success(
        `Application ${finalDecision === "APPROVE" ? "approved" : "rejected"}`,
        res.status
          ? `New status: ${res.status.replace(/_/g, " ").toLowerCase()}`
          : undefined,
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

  const openRow = (a) => {
    setDeciding(a);
    setComment("");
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
            <Button size="xs" variant="secondary" onClick={() => openRow(a)}>
              Review
            </Button>
          ) : (
            <Button size="xs" variant="ghost" onClick={() => openRow(a)}>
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
        title="Leave requests"
        subtitle="You decide step one. Approved requests then move to HR for the final decision — balances are reserved the moment an application is submitted."
        actions={
          <Button
            variant="secondary"
            onClick={tab === "inbox" ? loadInbox : loadApps}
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
        ]}
      />

      {tab === "inbox" ? (
        <Card>
          <div className="flex items-center justify-between border-b border-slate-200 p-3">
            <p className="text-xs font-medium text-slate-500">
              {inbox.total} request(s) awaiting your decision
            </p>
          </div>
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
                "Type",
                "Dates",
                "Days",
                "Reason",
                "Status",
                "Submitted",
                "",
              ]}
            >
              {inbox.rows.map((a) => renderRow(a, true))}
            </Table>
          ) : (
            <div className="p-4">
              <EmptyState
                icon={<Icon name="check" className="h-10 w-10" />}
                title="Your inbox is clear"
                description="No leave applications are waiting for you right now."
              />
            </div>
          )}
        </Card>
      ) : (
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
              <option value="">Any status</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.replace(/_/g, " ").toLowerCase()}
                </option>
              ))}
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
                  "Type",
                  "Dates",
                  "Days",
                  "Reason",
                  "Status",
                  "Submitted",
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
      )}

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

            {["PENDING_MANAGER", "PENDING_ADMIN"].includes(deciding.status) ? (
              <Field
                label="Comment"
                hint="Optional, but helpful for the employee and HR."
              >
                <Textarea
                  rows={2}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
              </Field>
            ) : null}

            {deciding.status === "PENDING_ADMIN" ? (
              <Alert tone="slate" title="Manager step complete">
                This request is now with HR for the final decision. You can
                still see the full trail here.
              </Alert>
            ) : null}

            {deciding.status === "APPROVED" ? (
              <Alert tone="emerald" title="Fully approved">
                Balances are committed and attendance is backfilled for these
                dates.
              </Alert>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
