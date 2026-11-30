import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiError, get, patch } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  Tabs,
} from "../../components/ui";
import { Icon } from "../../components/icons";
import StatusPill from "../../components/StatusPill";
import { DOW, formatDate } from "../../lib/format";

const emptyAddress = {
  line1: "",
  line2: "",
  city: "",
  state: "",
  postalCode: "",
  country: "",
};
const emptyEmergency = { name: "", relation: "", phone: "" };

export default function MyProfile() {
  const toast = useToast();
  const navigate = useNavigate();
  const { changePassword, logout, user } = useAuth();

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("personal");

  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState(emptyAddress);
  const [emergency, setEmergency] = useState(emptyEmergency);
  const [saving, setSaving] = useState(false);

  const [passwords, setPasswords] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [passwordBusy, setPasswordBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await get("/employees/me");
        if (cancelled) return;
        setProfile(res);
        setPhone(res.phone || "");
        setAddress({ ...emptyAddress, ...(res.address || {}) });
        setEmergency({ ...emptyEmergency, ...(res.emergencyContact || {}) });
      } catch (err) {
        if (!cancelled)
          toast.error("Could not load your profile", apiError(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const savePersonal = async () => {
    setSaving(true);
    try {
      const res = await patch("/employees/me", {
        phone,
        address,
        emergencyContact: emergency,
      });
      setProfile(res);
      setPhone(res.phone || "");
      setAddress({ ...emptyAddress, ...(res.address || {}) });
      setEmergency({ ...emptyEmergency, ...(res.emergencyContact || {}) });
      toast.success("Profile updated", "Employment data is managed by HR.");
    } catch (err) {
      toast.error("Could not save your profile", apiError(err));
    } finally {
      setSaving(false);
    }
  };

  const savePassword = async () => {
    if (passwords.newPassword.length < 8) {
      toast.warning("Password too short", "Use at least 8 characters.");
      return;
    }
    if (
      !/[A-Za-z]/.test(passwords.newPassword) ||
      !/[0-9]/.test(passwords.newPassword)
    ) {
      toast.warning(
        "Password too weak",
        "Include at least one letter and one number.",
      );
      return;
    }
    if (passwords.newPassword !== passwords.confirmPassword) {
      toast.warning(
        "Passwords do not match",
        "Type the same new password twice.",
      );
      return;
    }

    setPasswordBusy(true);
    try {
      await changePassword(passwords.currentPassword, passwords.newPassword);
      toast.success(
        "Password changed",
        "For security, sign in again with your new password.",
      );
      await logout();
      navigate("/login", { replace: true });
    } catch (err) {
      toast.error(
        "Could not change your password",
        apiError(err, "Check your current password and try again."),
      );
    } finally {
      setPasswordBusy(false);
    }
  };

  if (loading && !profile) {
    return (
      <div className="space-y-4">
        <PageHeader title="My profile" subtitle="Loading your details…" />
        <LoadingBlock rows={5} />
      </div>
    );
  }
  if (!profile) return null;

  const departmentLabel =
    profile.department?.name || user?.employee?.department?.name || "—";

  return (
    <div className="space-y-5">
      <PageHeader
        title="My profile"
        subtitle="Keep your contact details current. Name, department, role and shift settings can only be changed by HR."
      />

      <Card>
        <div className="flex flex-wrap items-center gap-4 card-pad">
          <Avatar name={profile.name} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="text-lg font-bold text-slate-900">{profile.name}</p>
            <p className="text-xs text-slate-500">
              {profile.designation} · {departmentLabel} ·{" "}
              <span className="font-mono">{profile.employeeCode}</span>
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <StatusPill kind="role" value={profile.role} dot={false} />
              <Badge
                tone={profile.status === "ACTIVE" ? "emerald" : "slate"}
                dot
              >
                {profile.status}
              </Badge>
              <Badge tone="slate">Joined {formatDate(profile.joinDate)}</Badge>
            </div>
          </div>
          <div className="text-right text-xs text-slate-500">
            <p className="font-semibold text-slate-700">Weekly off</p>
            <p>
              {(profile.weeklyOffDays || []).map((d) => DOW[d]).join(", ") ||
                "—"}
            </p>
          </div>
        </div>
      </Card>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "personal", label: "Contact details" },
          { value: "security", label: "Password" },
          { value: "employment", label: "Employment" },
        ]}
      />

      {tab === "personal" ? (
        <Card>
          <CardHeader
            title="Contact details"
            subtitle="You can edit these fields yourself."
          />
          <div className="space-y-4 card-pad">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Email"
                hint="Contact HR to change your sign-in email."
              >
                <Input value={profile.email} disabled />
              </Field>
              <Field label="Phone">
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                />
              </Field>
            </div>

            <div>
              <p className="label">Address</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  value={address.line1}
                  onChange={(e) =>
                    setAddress({ ...address, line1: e.target.value })
                  }
                  placeholder="Address line 1"
                />
                <Input
                  value={address.line2}
                  onChange={(e) =>
                    setAddress({ ...address, line2: e.target.value })
                  }
                  placeholder="Address line 2 (optional)"
                />
                <Input
                  value={address.city}
                  onChange={(e) =>
                    setAddress({ ...address, city: e.target.value })
                  }
                  placeholder="City"
                />
                <Input
                  value={address.state}
                  onChange={(e) =>
                    setAddress({ ...address, state: e.target.value })
                  }
                  placeholder="State"
                />
                <Input
                  value={address.postalCode}
                  onChange={(e) =>
                    setAddress({ ...address, postalCode: e.target.value })
                  }
                  placeholder="Postal code"
                />
                <Input
                  value={address.country}
                  onChange={(e) =>
                    setAddress({ ...address, country: e.target.value })
                  }
                  placeholder="Country"
                />
              </div>
            </div>

            <div>
              <p className="label">Emergency contact</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <Input
                  value={emergency.name}
                  onChange={(e) =>
                    setEmergency({ ...emergency, name: e.target.value })
                  }
                  placeholder="Full name"
                />
                <Input
                  value={emergency.relation}
                  onChange={(e) =>
                    setEmergency({ ...emergency, relation: e.target.value })
                  }
                  placeholder="Relation"
                />
                <Input
                  value={emergency.phone}
                  onChange={(e) =>
                    setEmergency({ ...emergency, phone: e.target.value })
                  }
                  placeholder="Phone"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button onClick={savePersonal} loading={saving}>
                <Icon name="check" className="h-4 w-4" /> Save changes
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {tab === "security" ? (
        <Card>
          <CardHeader
            title="Change password"
            subtitle="At least 8 characters, including a letter and a number."
          />
          <div className="space-y-4 card-pad">
            <Field label="Current password" required>
              <Input
                type="password"
                autoComplete="current-password"
                value={passwords.currentPassword}
                onChange={(e) =>
                  setPasswords({
                    ...passwords,
                    currentPassword: e.target.value,
                  })
                }
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="New password" required>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={passwords.newPassword}
                  onChange={(e) =>
                    setPasswords({ ...passwords, newPassword: e.target.value })
                  }
                />
              </Field>
              <Field label="Confirm new password" required>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={passwords.confirmPassword}
                  onChange={(e) =>
                    setPasswords({
                      ...passwords,
                      confirmPassword: e.target.value,
                    })
                  }
                />
              </Field>
            </div>

            <Alert tone="amber" title="You will be signed out">
              Changing your password revokes every active session, including
              this one, so you will sign in again.
            </Alert>

            <div className="flex justify-end">
              <Button onClick={savePassword} loading={passwordBusy}>
                <Icon name="shield" className="h-4 w-4" /> Update password
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {tab === "employment" ? (
        <Card>
          <CardHeader
            title="Employment details"
            subtitle="Maintained by HR — contact them if anything is wrong."
          />
          <div className="grid gap-4 card-pad sm:grid-cols-2">
            {[
              ["Employee code", profile.employeeCode],
              ["Designation", profile.designation],
              ["Department", departmentLabel],
              ["Reporting manager", profile.reportingManager?.name || "—"],
              ["Joining date", formatDate(profile.joinDate)],
              ["Role", profile.role],
              ["Account status", profile.status],
              [
                "Weekly off days",
                (profile.weeklyOffDays || []).map((d) => DOW[d]).join(", ") ||
                  "—",
              ],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-lg border border-slate-200 px-3 py-2.5"
              >
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  {label}
                </p>
                <p className="mt-0.5 text-sm font-medium text-slate-800">
                  {value}
                </p>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
