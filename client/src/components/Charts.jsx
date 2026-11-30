import { formatDateShort } from "../lib/format";

/**
 * Lightweight CSS-only charts. No charting dependency so the bundle stays small
 * and the visuals keep the same Tailwind palette as the rest of the app.
 */

export function TrendChart({ trend = [], height = 128 }) {
  if (!trend.length) {
    return (
      <div className="flex h-32 items-center justify-center text-xs text-slate-400">
        No attendance data yet
      </div>
    );
  }
  const peak = Math.max(1, ...trend.map((d) => d.present + d.absent + d.leave));

  return (
    <div>
      <div className="flex items-end gap-1.5" style={{ height }}>
        {trend.map((d) => {
          const present = (d.present / peak) * 100;
          const absent = (d.absent / peak) * 100;
          const leave = (d.leave / peak) * 100;
          return (
            <div
              key={d.date}
              className="group relative flex h-full flex-1 flex-col justify-end gap-0.5"
            >
              <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[10px] font-medium text-white shadow-lg group-hover:block">
                {formatDateShort(d.date)} · {d.present} present
                {d.absent ? ` · ${d.absent} absent` : ""}
                {d.leave ? ` · ${d.leave} leave` : ""}
              </div>
              <div
                className="w-full rounded-t bg-emerald-500/85 transition group-hover:bg-emerald-500"
                style={{ height: `${present}%` }}
              />
              {leave ? (
                <div
                  className="w-full bg-sky-400/80"
                  style={{ height: `${leave}%` }}
                />
              ) : null}
              {absent ? (
                <div
                  className="w-full bg-rose-400/80"
                  style={{ height: `${absent}%` }}
                />
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between text-[10px] font-medium text-slate-400">
        <span>{formatDateShort(trend[0].date)}</span>
        <span>{formatDateShort(trend[trend.length - 1].date)}</span>
      </div>
    </div>
  );
}

export function Legend() {
  const items = [
    { label: "Present", dot: "bg-emerald-500" },
    { label: "On leave", dot: "bg-sky-400" },
    { label: "Absent", dot: "bg-rose-400" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-500">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className={`h-2 w-2 rounded-full ${i.dot}`} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

/** Horizontal bar used for per-department coverage. */
export function MeterRow({ label, value, max, tone = "brand", hint }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  const tones = {
    brand: "bg-brand-500",
    emerald: "bg-emerald-500",
    amber: "bg-amber-500",
    rose: "bg-rose-500",
    sky: "bg-sky-500",
  };
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <p className="truncate text-xs font-semibold text-slate-700">{label}</p>
        <p className="shrink-0 text-[11px] font-medium text-slate-500">
          {hint || `${value} / ${max}`}
        </p>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full ${tones[tone] || tones.brand}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
