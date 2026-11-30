import { useCallback, useEffect, useMemo, useState } from "react";
import { apiError, downloadReport, get } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Table,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import { addDays, formatMinutes, mondayOf, todayStr } from "../../lib/format";

const KINDS = [
  {
    value: "attendance",
    label: "Attendance",
    icon: "check",
    description:
      "One row per employee-day with punch times and worked minutes.",
  },
  {
    value: "leave",
    label: "Leave",
    icon: "calendar",
    description: "Every application in the window with status and days.",
  },
  {
    value: "roster",
    label: "Roster",
    icon: "layers",
    description: "Published and draft assignments for a week.",
  },
  {
    value: "headcount",
    label: "Employee directory",
    icon: "users",
    description: "Current headcount with role, department and status.",
  },
];

export default function Reports() {
  const toast = useToast();
  const [kind, setKind] = useState("attendance");
  const [from, setFrom] = useState(addDays(todayStr(), -29));
  const [to, setTo] = useState(todayStr());
  const [weekStart, setWeekStart] = useState(mondayOf(todayStr()));
  const [departmentId, setDepartmentId] = useState("");
  const [status, setStatus] = useState("");
  const [departments, setDepartments] = useState([]);

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState("");

  const params = useMemo(() => {
    const base = {};
    if (departmentId) base.departmentId = departmentId;
    if (kind === "roster") base.weekStart = weekStart;
    else {
      base.from = from;
      base.to = to;
    }
    if (kind === "leave" && status) base.status = status;
    return base;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, from, to, weekStart, departmentId, status]);

  useEffect(() => {
    get("/departments/options")
      .then((res) => setDepartments(res || []))
      .catch(() => setDepartments([]));
  }, []);

  const run = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get(`/reports/${kind}`, params);
      setReport(res);
      if (!res?.rows?.length)
        toast.info(
          "No rows matched",
          "Widen the date range or clear the filters.",
        );
    } catch (err) {
      toast.error("Could not build the report", apiError(err));
      setReport(null);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, params]);

  useEffect(() => {
    run();
  }, [run]);

  const exportAs = async (format) => {
    setExporting(format);
    try {
      const filename = await downloadReport(kind, params, format);
      toast.success("Export ready", filename);
    } catch (err) {
      toast.error("Export failed", apiError(err));
    } finally {
      setExporting("");
    }
  };

  const preview = (report?.rows || []).slice(0, 100);
  const columns = report?.columns || [];

  const totalLabel = (key, value) => {
    if (typeof value !== "number") return value;
    if (key.toLowerCase().includes("minute")) return formatMinutes(value);
    return value.toLocaleString("en-GB");
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports"
        subtitle="Preview a report, then export the exact same rows as CSV or Excel. Exports respect your department scope."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => exportAs("csv")}
              loading={exporting === "csv"}
              disabled={!report}
            >
              <Icon name="download" className="h-4 w-4" /> CSV
            </Button>
            <Button
              onClick={() => exportAs("xlsx")}
              loading={exporting === "xlsx"}
              disabled={!report}
            >
              <Icon name="download" className="h-4 w-4" /> Excel
            </Button>
          </>
        }
      />

      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {KINDS.map((k) => (
          <button
            key={k.value}
            type="button"
            onClick={() => setKind(k.value)}
            className={`rounded-xl border p-3 text-left transition ${
              kind === k.value
                ? "border-brand-400 bg-brand-50/60 ring-1 ring-brand-200"
                : "border-slate-200 bg-white hover:bg-slate-50"
            }`}
          >
            <span className="flex items-center gap-2">
              <span
                className={`flex h-8 w-8 items-center justify-center rounded-lg ${kind === k.value ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-500"}`}
              >
                <Icon name={k.icon} className="h-4 w-4" />
              </span>
              <span className="text-sm font-semibold text-slate-800">
                {k.label}
              </span>
            </span>
            <span className="mt-2 block text-[11px] leading-relaxed text-slate-500">
              {k.description}
            </span>
          </button>
        ))}
      </div>

      <Card>
        <div className="flex flex-wrap items-end gap-2 border-b border-slate-200 p-3">
          {kind === "roster" ? (
            <Field label="Week starting" className="w-full sm:w-44">
              <Input
                type="date"
                value={weekStart}
                onChange={(e) => setWeekStart(mondayOf(e.target.value))}
              />
            </Field>
          ) : (
            <>
              <Field label="From" className="w-full sm:w-40">
                <Input
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </Field>
              <Field label="To" className="w-full sm:w-40">
                <Input
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </Field>
            </>
          )}
          <Field label="Department" className="w-full sm:w-48">
            <Select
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
          </Field>
          {kind === "leave" ? (
            <Field label="Status" className="w-full sm:w-44">
              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">Any status</option>
                <option value="PENDING_MANAGER">With manager</option>
                <option value="PENDING_ADMIN">With admin</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED_MANAGER">Rejected (manager)</option>
                <option value="REJECTED_ADMIN">Rejected (admin)</option>
                <option value="CANCELLED">Cancelled</option>
              </Select>
            </Field>
          ) : null}
          <Button
            variant="secondary"
            className="ml-auto"
            onClick={run}
            loading={loading}
          >
            <Icon name="refresh" className="h-4 w-4" /> Run
          </Button>
        </div>

        {report ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
              <div>
                <p className="text-sm font-semibold text-slate-800">
                  {report.title}
                </p>
                <p className="text-[11px] text-slate-500">{report.subtitle}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {Object.entries(report.totals || {})
                  .slice(0, 4)
                  .map(([k, v]) => (
                    <Badge key={k} tone="slate">
                      {k.replace(/([A-Z])/g, " $1").toLowerCase()}:{" "}
                      <span className="ml-1 font-mono">{totalLabel(k, v)}</span>
                    </Badge>
                  ))}
              </div>
            </div>

            {preview.length ? (
              <Table head={columns.map((c) => c.header)}>
                {preview.map((row, idx) => (
                  <tr key={idx} className="row-hover">
                    {columns.map((c) => (
                      <td key={c.key} className="td text-xs">
                        {typeof row[c.key] === "number" && /minute/i.test(c.key)
                          ? formatMinutes(row[c.key])
                          : (row[c.key] ?? "—")}
                      </td>
                    ))}
                  </tr>
                ))}
              </Table>
            ) : (
              <div className="p-4">
                <EmptyState
                  title="No rows"
                  description="Adjust the filters and run the report again."
                />
              </div>
            )}

            {report.rows.length > preview.length ? (
              <p className="border-t border-slate-100 px-4 py-2.5 text-[11px] text-slate-500">
                Showing the first {preview.length} of {report.rows.length} rows.
                The export contains every row.
              </p>
            ) : null}
          </>
        ) : (
          <div className="p-4">
            <EmptyState
              title="Nothing to preview yet"
              description="Choose a report type and press Run."
            />
          </div>
        )}
      </Card>
    </div>
  );
}
