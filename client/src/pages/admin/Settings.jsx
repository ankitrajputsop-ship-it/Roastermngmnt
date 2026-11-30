import { useEffect, useState } from "react";
import { apiError, get, patch } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import {
  Alert,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  Select,
  Toggle,
} from "../../components/ui";
import { Icon } from "../../components/icons";

const WEEK_DAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];

const TIMEZONES = [
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
];

const NUMBER_FIELDS = [
  {
    key: "minRestHours",
    label: "Minimum rest between shifts (hours)",
    hint: "Rosters flag overlaps shorter than this.",
  },
  {
    key: "punchWindowBeforeMinutes",
    label: "Punch window before shift (minutes)",
  },
  {
    key: "punchWindowAfterMinutes",
    label: "Punch window after shift (minutes)",
  },
  {
    key: "autoAbsentOffsetMinutes",
    label: "Auto-absent offset (minutes)",
    hint: "Grace plus this offset decides when “not started” becomes absent.",
  },
  {
    key: "missingPunchOutReminderMinutes",
    label: "Missing punch-out reminder (minutes)",
  },
  { key: "maxSessionHours", label: "Maximum single session (hours)" },
  {
    key: "halfDayThresholdPercent",
    label: "Half-day threshold (% of paid time)",
  },
  {
    key: "earlyDepartureThresholdMinutes",
    label: "Early departure threshold (minutes)",
  },
  { key: "overtimeThresholdMinutes", label: "Overtime threshold (minutes)" },
  { key: "exportMaxRows", label: "Maximum rows per export" },
];

export default function Settings() {
  const toast = useToast();
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await get("/settings");
        setSettings(res);
      } catch (err) {
        toast.error("Could not load settings", apiError(err));
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const payload = { ...settings };
      delete payload._id;
      delete payload.__v;
      delete payload.createdAt;
      delete payload.updatedAt;
      delete payload.updatedBy;
      const res = await patch("/settings", payload);
      setSettings(res);
      toast.success(
        "Settings saved",
        "Changes apply to new calculations immediately.",
      );
    } catch (err) {
      toast.error("Could not save settings", apiError(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleDay = (day) =>
    setSettings((s) => ({
      ...s,
      defaultWeeklyOffDays: (s.defaultWeeklyOffDays || []).includes(day)
        ? s.defaultWeeklyOffDays.filter((d) => d !== day)
        : [...(s.defaultWeeklyOffDays || []), day],
    }));

  if (loading && !settings) {
    return (
      <div className="space-y-4">
        <PageHeader title="Settings" />
        <LoadingBlock rows={8} />
      </div>
    );
  }
  if (!settings) return null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Organisation settings"
        subtitle="These values drive attendance windows, absence thresholds and export limits. Every change is audit logged."
        actions={
          <Button onClick={save} loading={saving}>
            <Icon name="check" className="h-4 w-4" /> Save settings
          </Button>
        }
      />

      <Alert tone="slate" title="Server time only">
        Punch timestamps are always taken from the API clock. Timezone changes
        affect how work dates are derived, not stored UTC values.
      </Alert>

      <Card>
        <CardHeader
          title="Calendar"
          subtitle="Timezone and the default working week"
        />
        <div className="grid gap-4 card-pad sm:grid-cols-2">
          <Field label="Organisation timezone">
            <Select
              value={settings.timezone}
              onChange={(e) =>
                setSettings({ ...settings, timezone: e.target.value })
              }
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Week starts on">
            <Select
              value={settings.weekStartsOn}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  weekStartsOn: Number(e.target.value),
                })
              }
            >
              {WEEK_DAYS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <p className="label">Default weekly off days</p>
            <div className="flex flex-wrap gap-1.5">
              {WEEK_DAYS.map((d) => {
                const active = (settings.defaultWeeklyOffDays || []).includes(
                  d.value,
                );
                return (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => toggleDay(d.value)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 ring-inset transition ${
                      active
                        ? "bg-brand-600 text-white ring-brand-600"
                        : "bg-white text-slate-600 ring-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Used for new employees; each employee can override this.
            </p>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Attendance rules"
          subtitle="Windows, thresholds and absence detection"
        />
        <div className="grid gap-4 card-pad sm:grid-cols-2 xl:grid-cols-3">
          {NUMBER_FIELDS.map((f) => (
            <Field key={f.key} label={f.label} hint={f.hint}>
              <Input
                type="number"
                value={settings[f.key] ?? 0}
                onChange={(e) =>
                  setSettings({ ...settings, [f.key]: Number(e.target.value) })
                }
              />
            </Field>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Delivery"
          subtitle="Notifications and export limits"
        />
        <div className="space-y-4 card-pad">
          <Toggle
            checked={Boolean(settings.emailEnabled)}
            onChange={(v) => setSettings({ ...settings, emailEnabled: v })}
            label="Email notifications"
            description="In-app notifications are always on. Email delivery requires SMTP configuration on the server."
          />
          <p className="text-xs text-slate-500">
            Exports above the row limit are truncated by the server and the
            report header states the effective range.
          </p>
        </div>
      </Card>

      <div className="flex justify-end">
        <Button onClick={save} loading={saving} size="lg">
          <Icon name="check" className="h-4 w-4" /> Save settings
        </Button>
      </div>
    </div>
  );
}
