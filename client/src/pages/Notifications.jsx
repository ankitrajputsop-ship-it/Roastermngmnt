import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiError, getWithMeta, post } from "../lib/api";
import { useToast } from "../context/ToastContext";
import { getSocket } from "../lib/socket";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Pagination,
  Tabs,
} from "../components/ui";
import { Icon } from "../components/icons";
import { cx, relativeTime } from "../lib/format";

const PRIORITY = {
  HIGH: { tone: "rose", label: "High" },
  NORMAL: { tone: "brand", label: "Normal" },
  LOW: { tone: "slate", label: "Low" },
};

export default function Notifications() {
  const toast = useToast();
  const [tab, setTab] = useState("all");
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ total: 0, unread: 0 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getWithMeta("/notifications", {
        page,
        limit: 20,
        unread: tab === "unread" ? true : undefined,
      });
      setRows(res.data || []);
      setMeta({ total: res.meta?.total || 0, unread: res.meta?.unread || 0 });
    } catch (err) {
      toast.error("Could not load notifications", apiError(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, tab]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return undefined;
    const onNew = () => load();
    socket.on("notification:new", onNew);
    return () => socket.off("notification:new", onNew);
  }, [load]);

  const markOne = async (row) => {
    if (row.readAt) return;
    try {
      await post(`/notifications/${row._id}/read`, {});
      setRows((list) =>
        list.map((n) =>
          n._id === row._id ? { ...n, readAt: new Date().toISOString() } : n,
        ),
      );
      setMeta((m) => ({ ...m, unread: Math.max(0, m.unread - 1) }));
    } catch (err) {
      toast.error("Could not mark as read", apiError(err));
    }
  };

  const markAll = async () => {
    setBusy(true);
    try {
      await post("/notifications/read-all", {});
      const now = new Date().toISOString();
      setRows((list) =>
        list.map((n) => (n.readAt ? n : { ...n, readAt: now })),
      );
      setMeta((m) => ({ ...m, unread: 0 }));
      toast.success("All caught up", "Every notification is marked as read.");
    } catch (err) {
      toast.error("Could not mark everything as read", apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(meta.total / 20));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Notifications"
        subtitle="Roster publications, leave decisions, corrections and missing punch reminders, newest first."
        actions={
          <Button
            variant="secondary"
            onClick={markAll}
            loading={busy}
            disabled={!meta.unread}
          >
            <Icon name="check" className="h-4 w-4" /> Mark all read
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          value={tab}
          onChange={(v) => {
            setTab(v);
            setPage(1);
          }}
          tabs={[
            { value: "all", label: "All", count: meta.total },
            { value: "unread", label: "Unread", count: meta.unread },
          ]}
        />
        <Button variant="ghost" size="sm" onClick={load}>
          <Icon name="refresh" className="h-4 w-4" /> Refresh
        </Button>
      </div>

      {loading && !rows.length ? (
        <Card className="space-y-2 card-pad">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skeleton h-12" />
          ))}
        </Card>
      ) : rows.length ? (
        <Card className="divide-y divide-slate-100">
          {rows.map((n) => {
            const priority = PRIORITY[n.priority] || PRIORITY.NORMAL;
            return (
              <div
                key={n._id}
                className={cx(
                  "flex items-start gap-3 px-4 py-3.5 transition",
                  !n.readAt && "bg-brand-50/40",
                )}
              >
                <span
                  className={cx(
                    "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                    n.readAt
                      ? "bg-slate-200"
                      : n.priority === "HIGH"
                        ? "bg-rose-500"
                        : "bg-brand-500",
                  )}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-slate-800">
                      {n.title}
                    </p>
                    {n.priority && n.priority !== "NORMAL" ? (
                      <Badge tone={priority.tone}>{priority.label}</Badge>
                    ) : null}
                    {!n.readAt ? <Badge tone="brand">New</Badge> : null}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                    {n.body}
                  </p>
                  <p className="mt-1 text-[10px] uppercase tracking-wide text-slate-400">
                    {relativeTime(n.createdAt)}
                    {n.type
                      ? ` · ${n.type.replace(/_/g, " ").toLowerCase()}`
                      : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {n.actionUrl ? (
                    <Link to={n.actionUrl}>
                      <Button size="xs" variant="secondary">
                        Open <Icon name="chevronRight" className="h-3 w-3" />
                      </Button>
                    </Link>
                  ) : null}
                  {!n.readAt ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => markOne(n)}
                    >
                      Mark read
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
          <Pagination
            page={page}
            totalPages={totalPages}
            total={meta.total}
            limit={20}
            onChange={setPage}
          />
        </Card>
      ) : (
        <EmptyState
          icon={<Icon name="bell" className="h-10 w-10" />}
          title={tab === "unread" ? "Nothing unread" : "No notifications yet"}
          description={
            tab === "unread"
              ? "You have read everything. New alerts will appear here in real time."
              : "When a roster is published or a request is decided, you will hear about it here."
          }
        />
      )}
    </div>
  );
}
