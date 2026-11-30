import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { apiError, get } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Select,
  Table,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import StatusPill from "../../components/StatusPill";
import {
  addDays,
  formatDate,
  formatRange,
  mondayOf,
  todayStr,
} from "../../lib/format";

export default function TeamRoster() {
  const toast = useToast();
  const [weekStart, setWeekStart] = useState(mondayOf(todayStr()));
  const [departmentId, setDepartmentId] = useState("");
  const [status, setStatus] = useState("");
  const [departments, setDepartments] = useState([]);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  const weekEnd = useMemo(() => addDays(weekStart, 6), [weekStart]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get("/rosters", {
        weekStart,
        departmentId: departmentId || undefined,
        status: status || undefined,
      });
      setRows(res || []);
    } catch (err) {
      toast.error("Could not load rosters", apiError(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart, departmentId, status]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    get("/departments/options")
      .then((res) => setDepartments(res || []))
      .catch(() => setDepartments([]));
  }, []);

  const published = rows.filter((r) => r.status === "PUBLISHED").length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Team roster"
        subtitle="Read-only view of the weekly rosters for the departments you manage. Only administrators can edit or publish."
        actions={
          <Button variant="secondary" onClick={load}>
            <Icon name="refresh" className="h-4 w-4" /> Refresh
          </Button>
        }
      />

      <Alert
        tone={published === rows.length && rows.length ? "emerald" : "amber"}
        title={
          published === rows.length && rows.length
            ? "All rosters published"
            : "Some rosters are not published yet"
        }
      >
        {rows.length
          ? `${published} of ${rows.length} roster(s) for this week are published. Draft rosters cannot be relied on for planning until they are published.`
          : "No rosters exist for this week yet."}
      </Alert>

      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setWeekStart(addDays(weekStart, -7))}
              aria-label="Previous week"
            >
              <Icon name="chevronLeft" className="h-4 w-4" />
            </Button>
            <div className="min-w-[11rem] text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Week
              </p>
              <p className="text-sm font-semibold text-slate-800">
                {formatRange(weekStart, weekEnd)}
              </p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setWeekStart(addDays(weekStart, 7))}
              aria-label="Next week"
            >
              <Icon name="chevronRight" className="h-4 w-4" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setWeekStart(mondayOf(todayStr()))}
            >
              This week
            </Button>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Select
              className="w-full sm:w-48"
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
            >
              <option value="">All departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
            <Select
              className="w-full sm:w-36"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="PUBLISHED">Published</option>
              <option value="ARCHIVED">Archived</option>
            </Select>
          </div>
        </div>

        {loading && !rows.length ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton h-10" />
            ))}
          </div>
        ) : rows.length ? (
          <Table
            head={[
              "Department",
              "Week",
              "Status",
              "Version",
              "Assignments",
              "Conflicts",
              "",
            ]}
          >
            {rows.map((r) => (
              <tr key={r.id} className="row-hover">
                <td className="td">
                  <p className="font-semibold text-slate-800">
                    {r.department?.name || "—"}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {r.department?.code}
                  </p>
                </td>
                <td className="td">
                  <p className="text-sm text-slate-700">
                    {formatRange(r.weekStart, r.weekEnd)}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {r.isoWeek || ""}
                  </p>
                </td>
                <td className="td">
                  <StatusPill kind="roster" value={r.status} />
                </td>
                <td className="td font-mono text-xs">v{r.version}</td>
                <td className="td text-xs text-slate-600">
                  {r.stats
                    ? `${r.stats.assignedCells} shift · ${r.stats.offCells} off · ${r.stats.holidayCells} holiday`
                    : "—"}
                </td>
                <td className="td">
                  {r.stats?.errors ? (
                    <Badge tone="rose">{r.stats.errors} error(s)</Badge>
                  ) : r.stats?.warnings ? (
                    <Badge tone="amber">{r.stats.warnings} warning(s)</Badge>
                  ) : (
                    <Badge tone="emerald">Clean</Badge>
                  )}
                </td>
                <td className="td text-right">
                  <Link to={`/team/roster/${r.id}`}>
                    <Button size="xs" variant="secondary">
                      <Icon name="eye" className="h-3.5 w-3.5" /> Open
                    </Button>
                  </Link>
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <div className="p-4">
            <EmptyState
              icon={<Icon name="layers" className="h-10 w-10" />}
              title={`No rosters for ${formatDate(weekStart)} – ${formatDate(weekEnd)}`}
              description="An administrator generates the draft, reviews conflicts and publishes it. It will appear here once created."
            />
          </div>
        )}
      </Card>
    </div>
  );
}
