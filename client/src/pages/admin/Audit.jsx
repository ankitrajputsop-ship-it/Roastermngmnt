import { useCallback, useEffect, useState } from "react";
import { apiError, getWithMeta } from "../../lib/api";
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
  Select,
  Table,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import {
  formatDate,
  formatTime,
  relativeTime,
  titleCase,
} from "../../lib/format";

const ENTITY_TYPES = [
  "EMPLOYEE",
  "DEPARTMENT",
  "SHIFT",
  "ROSTER",
  "ATTENDANCE",
  "LEAVE_APPLICATION",
  "LEAVE_TYPE",
  "HOLIDAY",
  "SETTINGS",
  "USER",
  "SYSTEM",
];

export default function AuditLogPage() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const [entityType, setEntityType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getWithMeta("/audit", {
        action: action || undefined,
        entityType: entityType || undefined,
        from: from || undefined,
        to: to || undefined,
        page,
        limit: 25,
      });
      setRows(res.data || []);
      setMeta(res.meta || { page, limit: 25, total: 0, totalPages: 1 });
    } catch (err) {
      toast.error("Could not load the audit trail", apiError(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, entityType, from, to, page]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Audit log"
        subtitle="Every privileged action is recorded with the actor, changed fields and request id. Entries are append-only."
        actions={
          <Button variant="secondary" onClick={load}>
            <Icon name="refresh" className="h-4 w-4" /> Refresh
          </Button>
        }
      />

      <Card>
        <div className="flex flex-wrap items-end gap-2 border-b border-slate-200 p-3">
          <Field label="Action" className="w-full sm:w-52">
            <Input
              value={action}
              onChange={(e) => {
                setAction(e.target.value.toUpperCase());
                setPage(1);
              }}
              placeholder="ROSTER_PUBLISHED"
            />
          </Field>
          <Field label="Entity" className="w-full sm:w-44">
            <Select
              value={entityType}
              onChange={(e) => {
                setEntityType(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All entities</option>
              {ENTITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {titleCase(t)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="From" className="w-full sm:w-36">
            <Input
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
            />
          </Field>
          <Field label="To" className="w-full sm:w-36">
            <Input
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
            />
          </Field>
          <span className="ml-auto text-xs font-medium text-slate-500">
            {meta.total} entr{meta.total === 1 ? "y" : "ies"}
          </span>
        </div>

        {loading && !rows.length ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="skeleton h-8" />
            ))}
          </div>
        ) : rows.length ? (
          <>
            <Table
              head={[
                "When",
                "Actor",
                "Action",
                "Entity",
                "Changed",
                "Source",
                "",
              ]}
            >
              {rows.map((r) => (
                <tr key={r._id} className="row-hover">
                  <td className="td">
                    <p className="text-xs font-medium text-slate-700">
                      {formatTime(r.at)}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      {formatDate(r.at)} · {relativeTime(r.at)}
                    </p>
                  </td>
                  <td className="td">
                    <p className="text-xs font-medium text-slate-700">
                      {r.actor?.email || "system"}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      {r.actorRole || r.actor?.role || "—"}
                    </p>
                  </td>
                  <td className="td">
                    <Badge tone="brand">{r.action}</Badge>
                  </td>
                  <td className="td text-xs text-slate-600">
                    {titleCase(r.entityType)}
                    {r.entityId ? (
                      <span className="ml-1 font-mono text-[10px] text-slate-400">
                        #{String(r.entityId).slice(-6)}
                      </span>
                    ) : null}
                  </td>
                  <td className="td max-w-[14rem] truncate text-[11px] text-slate-500">
                    {(r.changedFields || []).length
                      ? (r.changedFields || []).join(", ")
                      : "—"}
                  </td>
                  <td className="td font-mono text-[10px] text-slate-400">
                    {r.ip || "—"}
                  </td>
                  <td className="td text-right">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setDetail(r)}
                    >
                      Inspect
                    </Button>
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
              title="No audit entries"
              description="Try widening the date range or clearing the filters."
              icon={<Icon name="shield" className="h-10 w-10" />}
            />
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title="Audit entry"
        size="lg"
      >
        {detail ? (
          <div className="space-y-3 text-sm">
            <div className="grid gap-2 sm:grid-cols-2">
              <p>
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Action
                </span>
                <br />
                {detail.action}
              </p>
              <p>
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  When
                </span>
                <br />
                {new Date(detail.at).toLocaleString("en-GB")}
              </p>
              <p>
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Actor
                </span>
                <br />
                {detail.actor?.email || "system"}
              </p>
              <p>
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Request
                </span>
                <br />
                <span className="font-mono text-[11px]">
                  {detail.requestId || "—"}
                </span>
              </p>
            </div>
            {detail.reason ? (
              <p className="text-xs text-slate-600">
                <span className="font-semibold">Reason:</span> {detail.reason}
              </p>
            ) : null}
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Snapshot
              </p>
              <pre className="mt-1 max-h-80 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">
                {JSON.stringify(
                  { before: detail.before, after: detail.after },
                  null,
                  2,
                )}
              </pre>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
