import { useCallback, useEffect, useState } from "react";
import { apiError, get } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import {
  addDays,
  cx,
  formatDate,
  formatRange,
  formatTime24,
  mondayOf,
  todayStr,
} from "../../lib/format";

export default function MyRoster() {
  const toast = useToast();
  const [weekStart, setWeekStart] = useState(mondayOf(todayStr()));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get("/rosters/my-week", { weekStart });
      setData(res);
    } catch (err) {
      toast.error("Could not load your roster", apiError(err));
      setData(null);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart]);

  useEffect(() => {
    load();
  }, [load]);

  const today = todayStr();
  const days = data?.days || [];
  const shifts = days.filter((d) => d.type === "SHIFT");
  const offs = days.filter((d) => d.type === "OFF" || d.isHoliday);
  const todayCell = days.find((d) => d.date === today);

  return (
    <div className="space-y-5">
      <PageHeader
        title="My roster"
        subtitle="Your published shift assignments. Off days and holidays are shown for context — they are not shifts."
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setWeekStart(addDays(weekStart, -7))}
              aria-label="Previous week"
            >
              <Icon name="chevronLeft" className="h-4 w-4" />
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setWeekStart(mondayOf(todayStr()))}
            >
              This week
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setWeekStart(addDays(weekStart, 7))}
              aria-label="Next week"
            >
              <Icon name="chevronRight" className="h-4 w-4" />
            </Button>
          </>
        }
      />

      <Card>
        <CardHeader
          title={formatRange(weekStart, addDays(weekStart, 6))}
          subtitle={`${shifts.length} shift${shifts.length === 1 ? "" : "s"} · ${offs.length} off or holiday day(s)`}
          action={
            <Button size="sm" variant="ghost" onClick={load}>
              <Icon name="refresh" className="h-4 w-4" /> Refresh
            </Button>
          }
        />

        {loading && !data ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="skeleton h-14" />
            ))}
          </div>
        ) : days.length ? (
          <div className="divide-y divide-slate-100">
            {days.map((d) => {
              const isToday = d.date === today;
              const isPast = d.date < today;
              return (
                <div
                  key={d.date}
                  className={cx(
                    "flex flex-wrap items-center gap-3 px-5 py-3.5",
                    isToday && "bg-brand-50/50",
                    isPast && !isToday && "opacity-70",
                  )}
                >
                  <div className="w-16 shrink-0">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                      {d.label}
                    </p>
                    <p className="text-sm font-bold text-slate-800">
                      {formatDate(d.date, { day: "2-digit", month: "short" })}
                    </p>
                  </div>

                  <div className="min-w-0 flex-1">
                    {d.isHoliday ? (
                      <>
                        <p className="text-sm font-semibold text-violet-700">
                          {d.holidayName || "Holiday"}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Organisation holiday
                        </p>
                      </>
                    ) : d.type === "SHIFT" && d.shift ? (
                      <>
                        <p className="text-sm font-semibold text-slate-800">
                          {d.shift.name}{" "}
                          <span className="font-mono text-xs text-slate-500">
                            {d.shift.code}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatTime24(d.shift.startTime)} –{" "}
                          {formatTime24(d.shift.endTime)}
                          {d.startAt && d.endAt
                            ? ` · ${formatTime24(d.startAt)} → ${formatTime24(d.endAt)}`
                            : ""}
                        </p>
                      </>
                    ) : d.type === "OFF" ? (
                      <>
                        <p className="text-sm font-semibold text-slate-600">
                          Weekly off
                        </p>
                        <p className="text-[11px] text-slate-500">Rest day</p>
                      </>
                    ) : (
                      <>
                        <p className="text-sm font-semibold text-slate-500">
                          Not published
                        </p>
                        <p className="text-[11px] text-slate-400">
                          Your department roster is still a draft
                        </p>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {isToday ? <Badge tone="brand">Today</Badge> : null}
                    {d.type === "SHIFT" && d.shift ? (
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ring-slate-200"
                        style={{ color: d.shift.colour || "#4f46e5" }}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{
                            backgroundColor: d.shift.colour || "#6366f1",
                          }}
                        />
                        {d.shift.code}
                      </span>
                    ) : null}
                    {!d.published && !d.isHoliday ? (
                      <Badge tone="amber">Draft</Badge>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-4">
            <EmptyState
              icon={<Icon name="layers" className="h-10 w-10" />}
              title="No roster for this week"
              description="Your manager or HR has not published a roster covering these dates yet."
            />
          </div>
        )}
      </Card>

      {todayCell && !todayCell.published && !todayCell.isHoliday ? (
        <Alert tone="amber" title="Today's assignment is a draft">
          Draft rosters can still change. Your punch card will follow the shift
          once the roster is published; until then your default shift applies.
        </Alert>
      ) : null}

      <p className="text-[11px] text-slate-500">
        Shift times are shown in the organisation timezone. A night shift
        belongs to the day it starts, so a 22:00–06:00 shift on Monday is
        Monday&apos;s work date.
      </p>
    </div>
  );
}
