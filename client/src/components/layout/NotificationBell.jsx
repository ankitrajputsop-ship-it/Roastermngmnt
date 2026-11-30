import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { get, post } from "../../lib/api";
import { getSocket } from "../../lib/socket";
import { relativeTime } from "../../lib/format";
import { Icon } from "../icons";

const TONE_BAR = {
  HIGH: "bg-rose-500",
  NORMAL: "bg-brand-500",
  LOW: "bg-slate-400",
};

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const ref = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [rowsRes, countRes] = await Promise.all([
        get("/notifications", { limit: 8 }),
        get("/notifications/unread-count"),
      ]);
      setItems(rowsRes || []);
      setUnread(countRes?.count || 0);
    } catch {
      /* silent: the bell should never break the shell */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const socket = getSocket();
    if (!socket) return undefined;
    const onNew = () => load();
    socket.on("notification:new", onNew);
    return () => socket.off("notification:new", onNew);
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const onClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const markAll = async () => {
    await post("/notifications/read-all", {}).catch(() => {});
    load();
  };

  const markOne = async (id) => {
    await post(`/notifications/${id}/read`, {}).catch(() => {});
    load();
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="focus-ring relative flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
        aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
      >
        <Icon name="bell" className="h-[18px] w-[18px]" />
        {unread > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white ring-2 ring-white">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-[22rem] animate-fade-in overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-800">
              Notifications
            </p>
            <button
              type="button"
              onClick={markAll}
              className="text-xs font-medium text-brand-600 hover:text-brand-700"
            >
              Mark all read
            </button>
          </div>
          <div className="max-h-80 overflow-y-auto">
            {loading && !items.length ? (
              <div className="space-y-2 p-4">
                <div className="skeleton h-4" />
                <div className="skeleton h-4 w-4/5" />
              </div>
            ) : null}
            {!loading && !items.length ? (
              <p className="px-4 py-8 text-center text-xs text-slate-400">
                You&apos;re all caught up.
              </p>
            ) : null}
            {items.map((n) => (
              <button
                key={n._id}
                type="button"
                onClick={() => markOne(n._id)}
                className="flex w-full items-start gap-3 border-b border-slate-50 px-4 py-3 text-left transition hover:bg-slate-50"
              >
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.readAt ? "bg-slate-200" : TONE_BAR[n.priority] || TONE_BAR.NORMAL}`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-slate-800">
                    {n.title}
                  </span>
                  <span className="mt-0.5 block line-clamp-2 text-[11px] leading-relaxed text-slate-500">
                    {n.body}
                  </span>
                  <span className="mt-1 block text-[10px] uppercase tracking-wide text-slate-400">
                    {relativeTime(n.createdAt)}
                  </span>
                </span>
              </button>
            ))}
          </div>
          <Link
            to="/notifications"
            onClick={() => setOpen(false)}
            className="block border-t border-slate-100 px-4 py-2.5 text-center text-xs font-semibold text-brand-600 hover:bg-slate-50"
          >
            View all notifications
          </Link>
        </div>
      ) : null}
    </div>
  );
}
