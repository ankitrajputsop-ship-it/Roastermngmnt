import { useCallback, useEffect, useState } from "react";
import { apiError, getWithMeta } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  Field,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  Table,
  useDebounced,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import StatusPill from "../../components/StatusPill";
import { DOW, formatDate, ROLE_META } from "../../lib/format";

const LIMIT = 20;

export default function TeamMembers() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({
    page: 1,
    limit: LIMIT,
    total: 0,
    totalPages: 1,
  });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);
  const debounced = useDebounced(search);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getWithMeta("/employees", {
        search: debounced || undefined,
        role: role || undefined,
        status: status || undefined,
        page,
        limit: LIMIT,
      });
      setRows(res.data || []);
      setMeta(res.meta || { page, limit: LIMIT, total: 0, totalPages: 1 });
    } catch (err) {
      toast.error("Could not load your team", apiError(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, role, status, page]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Team members"
        subtitle="Read-only directory of the people in the departments you manage. Contact administrators for profile changes."
        actions={
          <Button variant="secondary" onClick={load}>
            <Icon name="refresh" className="h-4 w-4" /> Refresh
          </Button>
        }
      />

      <Card>
        <div className="flex flex-wrap items-end gap-2 border-b border-slate-200 p-3">
          <div className="w-full sm:w-64">
            <SearchInput
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(1);
              }}
              placeholder="Search name or code…"
            />
          </div>
          <Field label="Role" className="w-full sm:w-40">
            <Select
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All roles</option>
              <option value="MANAGER">Manager</option>
              <option value="EMPLOYEE">Employee</option>
            </Select>
          </Field>
          <Field label="Status" className="w-full sm:w-36">
            <Select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </Select>
          </Field>
          <span className="ml-auto text-xs font-medium text-slate-500">
            {meta.total} people
          </span>
        </div>

        {loading && !rows.length ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="skeleton h-10" />
            ))}
          </div>
        ) : rows.length ? (
          <>
            <Table
              head={[
                "Person",
                "Designation",
                "Department",
                "Reports to",
                "Role",
                "Status",
                "",
              ]}
            >
              {rows.map((e) => (
                <tr key={e.id} className="row-hover">
                  <td className="td">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={e.name} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-800">
                          {e.name}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">
                          {e.employeeCode} · {e.email}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="td text-xs text-slate-600">{e.designation}</td>
                  <td className="td text-xs text-slate-600">
                    {e.department?.name || "—"}
                  </td>
                  <td className="td text-xs text-slate-600">
                    {e.reportingManager?.name || "—"}
                  </td>
                  <td className="td">
                    <StatusPill kind="role" value={e.role} dot={false} />
                  </td>
                  <td className="td">
                    <Badge
                      tone={e.status === "ACTIVE" ? "emerald" : "slate"}
                      dot
                    >
                      {e.status === "ACTIVE" ? "Active" : "Inactive"}
                    </Badge>
                  </td>
                  <td className="td text-right">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setDetail(e)}
                    >
                      <Icon name="eye" className="h-3.5 w-3.5" /> View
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
              icon={<Icon name="users" className="h-10 w-10" />}
              title="No team members found"
              description="Adjust the filters, or check with an administrator that people are assigned to your department."
            />
          </div>
        )}
      </Card>

      <Drawer
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title="Team member"
      >
        {detail ? (
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <Avatar name={detail.name} size="lg" />
              <div className="min-w-0">
                <p className="text-base font-semibold text-slate-900">
                  {detail.name}
                </p>
                <p className="text-xs text-slate-500">
                  {detail.designation} · {detail.employeeCode}
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <StatusPill kind="role" value={detail.role} dot={false} />
                  <Badge
                    tone={detail.status === "ACTIVE" ? "emerald" : "slate"}
                  >
                    {detail.status}
                  </Badge>
                </div>
              </div>
            </div>

            <dl className="space-y-2.5 text-sm">
              {[
                ["Email", detail.email],
                ["Phone", detail.phone || "—"],
                ["Department", detail.department?.name || "—"],
                ["Reports to", detail.reportingManager?.name || "—"],
                ["Joined", formatDate(detail.joinDate)],
                [
                  "Weekly off",
                  (detail.weeklyOffDays || []).map((d) => DOW[d]).join(", ") ||
                    "—",
                ],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="flex items-start justify-between gap-4 border-b border-slate-100 pb-2"
                >
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                    {label}
                  </dt>
                  <dd className="text-right text-sm text-slate-700">{value}</dd>
                </div>
              ))}
            </dl>

            {detail.emergencyContact?.name ? (
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Emergency contact
                </p>
                <p className="mt-1 text-sm text-slate-700">
                  {detail.emergencyContact.name}
                  {detail.emergencyContact.relation
                    ? ` (${detail.emergencyContact.relation})`
                    : ""}
                  {detail.emergencyContact.phone
                    ? ` · ${detail.emergencyContact.phone}`
                    : ""}
                </p>
              </div>
            ) : null}

            <p className="text-[11px] leading-relaxed text-slate-500">
              Managers can view profiles and approve leave or corrections.
              Personal data, role and department changes are restricted to
              administrators.
            </p>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
