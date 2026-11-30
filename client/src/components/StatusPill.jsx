import { Badge } from "./ui";
import {
  ATTENDANCE_META,
  CORRECTION_META,
  LEAVE_META,
  ROLE_META,
  ROSTER_META,
  titleCase,
} from "../lib/format";

export default function StatusPill({
  kind = "attendance",
  value,
  className,
  dot = true,
}) {
  const maps = {
    attendance: ATTENDANCE_META,
    leave: LEAVE_META,
    roster: ROSTER_META,
    correction: CORRECTION_META,
    role: ROLE_META,
  };
  const map = maps[kind] || ATTENDANCE_META;
  const meta = map[value] || {
    label: value ? titleCase(value) : "—",
    tone: "slate",
  };
  return (
    <Badge tone={meta.tone} dot={dot} className={className}>
      {meta.label}
    </Badge>
  );
}
