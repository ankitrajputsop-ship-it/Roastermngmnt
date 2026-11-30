# 04 — Database Design (MongoDB / Mongoose)

**Spec reference:** §13 Database Architecture.
**Conventions:** every collection has `createdAt`, `updatedAt` (via `{ timestamps: true }`), and
`__v` (version key). Soft-deletable collections additionally carry `isDeleted: Boolean` and `deletedAt`.
All `ObjectId` references are real `ref`s; no stringified ids.

---

## 1. Entity–relationship overview

```mermaid
erDiagram
    USERS ||--o| EMPLOYEES : "1:1 account"
    DEPARTMENTS ||--o{ EMPLOYEES : "employs"
    DEPARTMENTS ||--o| EMPLOYEES : "manager of"
    DEPARTMENTS ||--o| EMPLOYEES : "head of"
    EMPLOYEES ||--o{ EMPLOYEES : "reports to"
    DEPARTMENTS ||--o{ ROSTERS : "week header"
    ROSTERS ||--o{ ROSTERENTRIES : "7 x N cells"
    ROSTERS ||--o{ ROSTERVERSIONS : "snapshots"
    SHIFTS ||--o{ ROSTERENTRIES : "assigned"
    EMPLOYEES ||--o{ ROSTERENTRIES : "assigned to"
    EMPLOYEES ||--o{ ATTENDANCES : "daily record"
    SHIFTS ||--o{ ATTENDANCES : "scheduled"
    ROSTERENTRIES ||--o| ATTENDANCES : "expected shift"
    EMPLOYEES ||--o{ ATTENDANCEPUNCHES : "raw events"
    ATTENDANCES ||--o{ ATTENDANCEPUNCHES : "sessions"
    ATTENDANCES ||--o{ ATTENDANCECORRECTIONS : "corrected by"
    EMPLOYEES ||--o{ ATTENDANCECORRECTIONS : "raises"
    LEAVETYPES ||--o{ LEAVEAPPLICATIONS : "typed as"
    LEAVETYPES ||--o{ LEAVEBALANCES : "allocated in"
    EMPLOYEES ||--o{ LEAVEBALANCES : "holds"
    EMPLOYEES ||--o{ LEAVEAPPLICATIONS : "applies"
    LEAVEAPPLICATIONS ||--o{ ATTENDANCES : "creates LEAVE rows"
    EMPLOYEES ||--o{ NOTIFICATIONS : "receives"
    EMPLOYEES ||--o{ AUDITLOGS : "performs"
    DEPARTMENTS ||--o{ HOLIDAYS : "scoped to (optional)"
    EMPLOYEES ||--o{ REFRESHTOKENS : "sessions"
```

---

## 2. Collection catalogue

| #   | Collection              | Purpose                   | Soft delete     | Growth rate                |
| --- | ----------------------- | ------------------------- | --------------- | -------------------------- |
| 1   | `users`                 | Auth identity             | no (`isActive`) | low                        |
| 2   | `refreshtokens`         | Rotating refresh sessions | no (purged)     | medium                     |
| 3   | `departments`           | Org structure             | yes             | very low                   |
| 4   | `employees`             | Workforce master          | yes             | low                        |
| 5   | `shifts`                | Shift templates           | yes             | very low                   |
| 6   | `rosters`               | Weekly roster header      | no (archived)   | low                        |
| 7   | `rosterentries`         | Roster cells              | no              | **high** (emps × 7/wk)     |
| 8   | `rosterversions`        | Publish snapshots         | no              | medium                     |
| 9   | `attendances`           | Derived daily attendance  | no              | **very high** (emps × 365) |
| 10  | `attendancepunches`     | Immutable raw events      | **never**       | high                       |
| 11  | `attendancecorrections` | Correction requests       | no              | low                        |
| 12  | `leavetypes`            | Policy definitions        | yes             | very low                   |
| 13  | `leavebalances`         | Per employee/type/year    | no              | medium                     |
| 14  | `leaveapplications`     | Requests + approvals      | no (cancelled)  | medium                     |
| 15  | `holidays`              | Holiday calendar          | yes             | very low                   |
| 16  | `notifications`         | In-app inbox              | no (purged 90d) | **very high**              |
| 17  | `auditlogs`             | Immutable trail           | **never**       | high                       |
| 18  | `orgsettings`           | Singleton config          | no              | singleton                  |
| 19  | `counters`              | Atomic sequences          | no              | small                      |
| 20  | `jobs`                  | Cron lock + state         | no              | small                      |

---

## 3. `users`

| Field                | Type                     | Constraints                                                    | Notes                                              |
| -------------------- | ------------------------ | -------------------------------------------------------------- | -------------------------------------------------- |
| `_id`                | ObjectId                 | PK                                                             |                                                    |
| `email`              | String                   | required, **unique**, lowercase, trimmed, valid email, max 190 | Login identifier                                   |
| `passwordHash`       | String                   | required, `select: false`                                      | bcrypt cost 12                                     |
| `role`               | String enum              | `ADMIN`\|`MANAGER`\|`EMPLOYEE`, required                       | Mirrors `employees.role`; source of truth for auth |
| `employee`           | ObjectId → `employees`   | required, **unique**, `ref`                                    | 1:1                                                |
| `department`         | ObjectId → `departments` | required, `ref`                                                | Denormalised for scope resolution speed            |
| `isActive`           | Boolean                  | default `true`                                                 | Deactivation                                       |
| `tokenVersion`       | Number                   | default `0`                                                    | Incremented to invalidate all access tokens        |
| `mustChangePassword` | Boolean                  | default `true` on admin-created                                | Forces password change                             |
| `lastLoginAt`        | Date                     |                                                                |                                                    |
| `failedLoginCount`   | Number                   | default 0                                                      | Throttling                                         |
| `lockedUntil`        | Date                     |                                                                | Set by AUTH-07                                     |
| `passwordChangedAt`  | Date                     |                                                                |                                                    |

**Validation:** email regex; `role` derived from employee on create (never accepted from client for
`ADMIN`-creating-`ADMIN` unless the actor is `ADMIN`).
**Indexes:** `{ email: 1 }` unique · `{ employee: 1 }` unique · `{ role: 1, isActive: 1 }` · `{ department: 1 }`.

---

## 4. `refreshtokens`

| Field             | Type                       | Constraints                                                                              | Notes                                                      |
| ----------------- | -------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `user`            | ObjectId → `users`         | required                                                                                 |                                                            |
| `familyId`        | String (uuid)              | required, indexed                                                                        | Rotation family                                            |
| `tokenHash`       | String                     | required, **unique**                                                                     | SHA-256 of the opaque token; the raw token is never stored |
| `expiresAt`       | Date                       | required                                                                                 | 7 days                                                     |
| `rotatedAt`       | Date                       |                                                                                          | Set when consumed                                          |
| `revokedAt`       | Date                       |                                                                                          |                                                            |
| `revokedReason`   | String enum                | `LOGOUT`\|`ROTATED`\|`REUSE_DETECTED`\|`ROLE_CHANGED`\|`DEACTIVATED`\|`PASSWORD_CHANGED` |                                                            |
| `replacedBy`      | ObjectId → `refreshtokens` |                                                                                          | Chain link for forensics                                   |
| `ip`, `userAgent` | String                     |                                                                                          |                                                            |
| `lastUsedAt`      | Date                       |                                                                                          |                                                            |

**Indexes:** `{ tokenHash: 1 }` unique · `{ user: 1, revokedAt: 1 }` · `{ familyId: 1 }` ·
`{ expiresAt: 1 }` with TTL index `expireAfterSeconds: 0`.

---

## 5. `departments`

| Field           | Type                   | Constraints                                                | Notes                                                                           |
| --------------- | ---------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `name`          | String                 | required, **unique** (case-insensitive collation), max 100 |                                                                                 |
| `code`          | String                 | required, **unique**, uppercase, 2–10, `^[A-Z0-9]+$`       | Immutable once history exists                                                   |
| `description`   | String                 | max 500                                                    |                                                                                 |
| `head`          | ObjectId → `employees` | optional                                                   | Senior owner                                                                    |
| `manager`       | ObjectId → `employees` | optional                                                   | The `MANAGER` role owner; drives scope                                          |
| `status`        | String enum            | `ACTIVE`\|`INACTIVE`, default `ACTIVE`                     |                                                                                 |
| `employeeCount` | Number                 | **virtual / computed**                                     | Not persisted (avoids drift) — computed via `$lookup`+`$count` in list endpoint |
| `isDeleted`     | Boolean                | default false                                              |                                                                                 |

**Seeded rows:** `IT`, `HR`, `FIN`, `OPS`, `PROC`.
**Indexes:** `{ code: 1 }` unique · `{ name: 1 }` unique (collation `en`, strength 2) · `{ manager: 1 }` · `{ head: 1 }` · `{ status: 1, isDeleted: 1 }`.

---

## 6. `employees`

| Field                   | Type                              | Constraints                                        | Notes                                  |
| ----------------------- | --------------------------------- | -------------------------------------------------- | -------------------------------------- |
| `employeeCode`          | String                            | required, **unique**, immutable, `^EMP-\d{4,}$`    | ADR-20                                 |
| `firstName`, `lastName` | String                            | required, max 60                                   | `fullName` is a virtual                |
| `email`                 | String                            | required, **unique**, lowercase                    | Must equal `users.email`               |
| `phone`                 | String                            | optional, `^\+?[0-9\-\s]{7,20}$`                   |                                        |
| `department`            | ObjectId → `departments`          | required                                           |                                        |
| `designation`           | String                            | required, max 100                                  |                                        |
| `role`                  | String enum                       | `ADMIN`\|`MANAGER`\|`EMPLOYEE`, default `EMPLOYEE` | Mirrors user                           |
| `reportingManager`      | ObjectId → `employees`            | optional (required for non-ADMIN)                  | Must be MANAGER/ADMIN, ≠ self, acyclic |
| `defaultShift`          | ObjectId → `shifts`               | optional                                           | Fallback when roster has no entry      |
| `weeklyOffDays`         | [Number]                          | default `[0,6]` (Sun, Sat), each 0–6               | 0 = Sunday (ISO-ish, documented)       |
| `joinDate`              | Date                              | required                                           |                                        |
| `exitDate`              | Date                              | optional                                           | Set on deactivation                    |
| `status`                | String enum                       | `ACTIVE`\|`INACTIVE`\|`ON_LEAVE_LONG`              |                                        |
| `address`               | Object                            | `{line1, line2, city, state, postalCode, country}` | Self-editable                          |
| `emergencyContact`      | Object                            | `{name, relation, phone}`                          | Self-editable                          |
| `avatarFileId`          | ObjectId → uploaded file metadata | optional                                           |                                        |
| `isDeleted`             | Boolean                           | default false                                      |                                        |

**Business validation (service layer):** department must be `ACTIVE` & not deleted; reporting manager
must be active with role `MANAGER`/`ADMIN`; cycle detection walks up to depth 20.
**Indexes:** `{ employeeCode: 1 }` unique · `{ email: 1 }` unique · `{ department: 1, status: 1 }` ·
`{ reportingManager: 1 }` · `{ role: 1 }` · text index `{ firstName, lastName, employeeCode, email }`
(for search) · `{ status: 1, isDeleted: 1 }`.

---

## 7. `shifts`

| Field               | Type        | Constraints                            | Notes                                    |
| ------------------- | ----------- | -------------------------------------- | ---------------------------------------- |
| `name`              | String      | required, unique, max 60               | "Morning", "Evening", "Night"            |
| `code`              | String      | required, unique, uppercase, 1–5       | `A`, `B`, `C`                            |
| `startTime`         | String      | required, `^([01]\d\|2[0-3]):[0-5]\d$` | Local `HH:mm` in ORG_TIMEZONE            |
| `endTime`           | String      | required, same pattern                 |                                          |
| `crossesMidnight`   | Boolean     | **derived server-side**                | ADR-07 / SFT-04                          |
| `breakMinutes`      | Number      | default 60, 0–240                      | Unpaid                                   |
| `graceMinutes`      | Number      | default 10, 0–120                      |                                          |
| `minStaffing`       | Number      | default 1, 0–500                       |                                          |
| `maxStaffing`       | Number      | default 0 (0 = unlimited), ≤ 500       | Must be ≥ minStaffing when > 0           |
| `restHoursOverride` | Number      | optional                               | Falls back to `orgsettings.minRestHours` |
| `colour`            | String      | hex, default palette by code           | UI chip colour                           |
| `status`            | String enum | `ACTIVE`\|`INACTIVE`                   |                                          |
| `isDeleted`         | Boolean     | default false                          |                                          |

**Virtuals:** `grossMinutes` = `((end − start + 1440) % 1440 || 1440)`; `paidMinutes` = `gross − break`.
**Indexes:** `{ code: 1 }` unique · `{ status: 1, isDeleted: 1 }`.

---

## 8. `rosters` (week header)

| Field           | Type                     | Constraints                                                 | Notes                           |
| --------------- | ------------------------ | ----------------------------------------------------------- | ------------------------------- |
| `department`    | ObjectId → `departments` | required                                                    |                                 |
| `weekStart`     | String `YYYY-MM-DD`      | required, must be Monday                                    | ADR-04                          |
| `weekStartDate` | Date                     | required (UTC midnight of weekStart)                        | Range queries                   |
| `weekEnd`       | String `YYYY-MM-DD`      | derived (`weekStart + 6`)                                   |                                 |
| `isoWeek`       | String                   | `2026-W48`                                                  | Display + sorting               |
| `status`        | String enum              | `DRAFT`\|`PUBLISHED`\|`ARCHIVED`                            |                                 |
| `version`       | Number                   | default 1                                                   | Optimistic concurrency (ADR-14) |
| `createdBy`     | ObjectId → `users`       | required                                                    |                                 |
| `publishedBy`   | ObjectId → `users`       | optional                                                    |                                 |
| `publishedAt`   | Date                     | optional                                                    |                                 |
| `copiedFrom`    | ObjectId → `rosters`     | optional                                                    | Provenance                      |
| `generatedAt`   | Date                     | optional                                                    |                                 |
| `stats`         | Object                   | `{assignedCells, offCells, holidayCells, warnings, errors}` | Cached for list views           |
| `notes`         | String                   | max 500                                                     |                                 |

**Unique:** `{ department: 1, weekStart: 1 }` — exactly one roster per department-week.
**Indexes:** `{ department: 1, weekStartDate: -1 }` · `{ status: 1, weekStartDate: -1 }` · `{ publishedAt: -1 }`.

---

## 9. `rosterentries` (cells)

| Field         | Type                     | Constraints                                | Notes                          |
| ------------- | ------------------------ | ------------------------------------------ | ------------------------------ |
| `roster`      | ObjectId → `rosters`     | required                                   |                                |
| `department`  | ObjectId → `departments` | required, denormalised                     | Scoping without a join         |
| `employee`    | ObjectId → `employees`   | required                                   |                                |
| `date`        | String `YYYY-MM-DD`      | required                                   | Work date                      |
| `dateObj`     | Date                     | required (UTC midnight)                    | Range queries                  |
| `dayOfWeek`   | Number                   | 0–6, derived                               | Grid assembly                  |
| `type`        | String enum              | `SHIFT`\|`OFF`\|`HOLIDAY`                  |                                |
| `shift`       | ObjectId → `shifts`      | required when `type = SHIFT`, else `null`  |                                |
| `startAt`     | Date                     | derived absolute instant                   | Overlap/rest math (ADR-07)     |
| `endAt`       | Date                     | derived absolute instant (may be next day) |                                |
| `paidMinutes` | Number                   | snapshot of shift paid minutes             | Survives shift edits (SFT-07)  |
| `isModified`  | Boolean                  | default false                              | Highlights unsaved-ish changes |
| `conflicts`   | [Object]                 | `{code, message, severity}`                | Materialised validation output |
| `updatedBy`   | ObjectId → `users`       |                                            |                                |

**Unique:** `{ roster: 1, employee: 1, date: 1 }` — one assignment per employee per day (ADR-06).
**Indexes:** `{ roster: 1, date: 1 }` · `{ employee: 1, date: 1 }` · `{ department: 1, date: 1 }` · `{ shift: 1, date: 1 }`.

> `{ employee, date }` is the index that makes "what shift is this person on, on this date?" an
> O(log n) lookup during punch validation.

---

## 10. `rosterversions`

| Field            | Type                 | Constraints                                           | Notes                                                          |
| ---------------- | -------------------- | ----------------------------------------------------- | -------------------------------------------------------------- |
| `roster`         | ObjectId → `rosters` | required                                              |                                                                |
| `version`        | Number               | required                                              |                                                                |
| `snapshot`       | Array                | full copy of entries at publish time                  | `[{employee, date, type, shift, startAt, endAt, paidMinutes}]` |
| `diff`           | Object               | `{added[], removed[], changed[]}` vs previous version | Drives `SHIFT_CHANGED` notifications                           |
| `publishedBy`    | ObjectId → `users`   | required                                              |                                                                |
| `publishedAt`    | Date                 | required                                              |                                                                |
| `recipientCount` | Number               |                                                       |                                                                |
| `checksum`       | String               | SHA-256 of canonicalised snapshot                     | Tamper detection                                               |

**Unique:** `{ roster: 1, version: 1 }`. **Indexes:** `{ roster: 1, version: -1 }`.

---

## 11. `attendances` (derived daily record)

| Field                  | Type                           | Constraints                                                                                                    | Notes                            |
| ---------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `employee`             | ObjectId → `employees`         | required                                                                                                       |                                  |
| `department`           | ObjectId → `departments`       | required, denormalised                                                                                         | Scoped queries                   |
| `workDate`             | String `YYYY-MM-DD`            | required                                                                                                       | ADR-04                           |
| `dateObj`              | Date                           | required (UTC midnight), indexed                                                                               | Range queries                    |
| `shift`                | ObjectId → `shifts`            | optional                                                                                                       |                                  |
| `shiftSource`          | String enum                    | `ROSTER`\|`DEFAULT`\|`NONE`                                                                                    | Traceability                     |
| `rosterEntry`          | ObjectId → `rosterentries`     | optional                                                                                                       |                                  |
| `scheduledStart`       | Date                           | snapshot                                                                                                       |                                  |
| `scheduledEnd`         | Date                           | snapshot                                                                                                       |                                  |
| `scheduledPaidMinutes` | Number                         | snapshot                                                                                                       |                                  |
| `sessions`             | [Object]                       | `{inAt, outAt, breakMinutes, closed, autoClosed, source}`                                                      | Multiple per day (ADR-19)        |
| `firstInAt`            | Date                           | derived                                                                                                        |                                  |
| `lastOutAt`            | Date                           | derived                                                                                                        |                                  |
| `workedMinutes`        | Number                         | `Σ(out − in) − breaks`                                                                                         |                                  |
| `breakMinutes`         | Number                         |                                                                                                                |                                  |
| `lateMinutes`          | Number                         |                                                                                                                |                                  |
| `earlyMinutes`         | Number                         |                                                                                                                |                                  |
| `overtimeMinutes`      | Number                         |                                                                                                                |                                  |
| `overtimeApproved`     | Boolean                        | default false                                                                                                  | Q5                               |
| `status`               | String enum                    | `NOT_STARTED`\|`PRESENT`\|`LATE`\|`HALF_DAY`\|`ABSENT`\|`WEEKLY_OFF`\|`HOLIDAY`\|`LEAVE`\|`PENDING_CORRECTION` |                                  |
| `leaveApplication`     | ObjectId → `leaveapplications` | set when status = LEAVE                                                                                        |                                  |
| `holiday`              | ObjectId → `holidays`          | set when status = HOLIDAY                                                                                      |                                  |
| `hasCorrection`        | Boolean                        | default false                                                                                                  |                                  |
| `originalValues`       | Object                         | last pre-correction snapshot                                                                                   | Audit support                    |
| `isLocked`             | Boolean                        | default false                                                                                                  | Payroll period lock (Admin only) |
| `computedAt`           | Date                           |                                                                                                                | Recompute timestamp              |

**Unique:** `{ employee: 1, workDate: 1 }` — the core integrity constraint (ADR-05/19).
**Indexes:** `{ department: 1, dateObj: -1 }` · `{ workDate: 1, status: 1 }` · `{ employee: 1, dateObj: -1 }` ·
`{ shift: 1, workDate: 1 }` · `{ status: 1, dateObj: -1 }`.

---

## 12. `attendancepunches` (immutable)

| Field               | Type                               | Constraints                                          | Notes                                         |
| ------------------- | ---------------------------------- | ---------------------------------------------------- | --------------------------------------------- |
| `employee`          | ObjectId → `employees`             | required, immutable                                  |                                               |
| `attendance`        | ObjectId → `attendances`           | required                                             |                                               |
| `workDate`          | String `YYYY-MM-DD`                | required                                             | Resolved at insert                            |
| `type`              | String enum                        | `IN`\|`OUT`                                          |                                               |
| `at`                | Date                               | required                                             | **Server clock** (spec §6)                    |
| `source`            | String enum                        | `WEB`\|`MOBILE`\|`BIOMETRIC`\|`CORRECTION`\|`SYSTEM` |                                               |
| `sessionIndex`      | Number                             |                                                      | Groups pairs                                  |
| `ip`, `userAgent`   | String                             |                                                      |                                               |
| `correctionRequest` | ObjectId → `attendancecorrections` | set when `source = CORRECTION`                       |                                               |
| `reason`            | String                             |                                                      | Required when `source ∈ {CORRECTION, SYSTEM}` |
| `createdBy`         | ObjectId → `users`                 | null for self-punch                                  |                                               |

**No update/delete routes exist.** Mongoose schema sets `strict: true` and the service layer never
issues `updateOne`/`deleteOne` on this collection. Enforced by a repository wrapper exposing only
`append()` and `find()`.
**Indexes:** `{ employee: 1, at: 1 }` · `{ attendance: 1, at: 1 }` · `{ workDate: 1 }`.

---

## 13. `attendancecorrections`

| Field            | Type                     | Constraints                                                    | Notes                  |
| ---------------- | ------------------------ | -------------------------------------------------------------- | ---------------------- |
| `employee`       | ObjectId → `employees`   | required                                                       | Requester              |
| `department`     | ObjectId                 | required, denormalised                                         |                        |
| `attendance`     | ObjectId → `attendances` | required                                                       |                        |
| `workDate`       | String                   | required                                                       |                        |
| `type`           | String enum              | `IN`\|`OUT`\|`BOTH`\|`MISSING_PUNCH_OUT`\|`MISSING_PUNCH_IN`   |                        |
| `originalValues` | Object                   | `{firstInAt, lastOutAt, workedMinutes, status}`                | Snapshot at submission |
| `requestedInAt`  | Date                     | conditional                                                    |                        |
| `requestedOutAt` | Date                     | conditional                                                    |                        |
| `reason`         | String                   | required, 10–500 chars                                         |                        |
| `attachmentId`   | ObjectId                 | optional                                                       |                        |
| `status`         | String enum              | `PENDING_MANAGER`\|`APPROVED`\|`REJECTED`\|`CANCELLED`         |                        |
| `currentStep`    | Number                   | 0-based                                                        |                        |
| `approvalSteps`  | [Object]                 | `{step, approverRole, approver, decision, comment, decidedAt}` |                        |
| `appliedAt`      | Date                     |                                                                | When the recompute ran |
| `auditRef`       | ObjectId → `auditlogs`   |                                                                |                        |

**Unique (partial):** `{ employee: 1, workDate: 1 }` where `status = PENDING_MANAGER` — one open
correction per day.
**Indexes:** `{ status: 1, createdAt: -1 }` · `{ department: 1, status: 1 }` · `{ employee: 1, workDate: -1 }`.

---

## 14. `leavetypes`

| Field                       | Type        | Constraints                 | Notes                                |
| --------------------------- | ----------- | --------------------------- | ------------------------------------ |
| `name`                      | String      | required, unique            | "Casual Leave"                       |
| `code`                      | String      | required, unique, uppercase | `CL`, `SL`, `EL`, `EMERGENCY`, `LWP` |
| `isPaid`                    | Boolean     | required                    | `LWP` = false                        |
| `annualAllocation`          | Number      | ≥ 0                         | Default days/year                    |
| `carryForwardEnabled`       | Boolean     | default false               |                                      |
| `carryForwardCap`           | Number      | default 0                   |                                      |
| `maxDaysPerRequest`         | Number      | ≥ 1                         |                                      |
| `maxConsecutiveDays`        | Number      | optional                    |                                      |
| `minNoticeDays`             | Number      | default 0                   |                                      |
| `requiresDocument`          | Boolean     | default false               |                                      |
| `requiresDocumentAfterDays` | Number      | default 2                   | Q8                                   |
| `excludeHolidays`           | Boolean     | default true                | Q4                                   |
| `excludeWeeklyOffs`         | Boolean     | default true                | Q4                                   |
| `allowHalfDay`              | Boolean     | default false               |                                      |
| `balanceTracked`            | Boolean     | default true                | `LWP` may be false                   |
| `colour`                    | String      | hex                         | Calendar                             |
| `status`                    | String enum | `ACTIVE`\|`INACTIVE`        |                                      |
| `isDeleted`                 | Boolean     | default false               |                                      |

**Seed values:** `CL 12 paid`, `SL 10 paid (document after 2 days)`, `EL 15 paid carry-forward cap 10`,
`EMERGENCY 5 paid (document required)`, `LWP 0 unpaid (no balance tracking, always allowed)`.
**Indexes:** `{ code: 1 }` unique · `{ status: 1, isDeleted: 1 }`.

---

## 15. `leavebalances`

| Field                                    | Type                    | Constraints                                                            | Notes                               |
| ---------------------------------------- | ----------------------- | ---------------------------------------------------------------------- | ----------------------------------- |
| `employee`                               | ObjectId → `employees`  | required                                                               |                                     |
| `leaveType`                              | ObjectId → `leavetypes` | required                                                               |                                     |
| `year`                                   | Number                  | required                                                               | 2026                                |
| `allocated`                              | Number                  | ≥ 0                                                                    | Annual entitlement (+ admin grants) |
| `carriedForward`                         | Number                  | ≥ 0                                                                    | From prior year                     |
| `used`                                   | Number                  | ≥ 0                                                                    | Committed on final approval         |
| `pending`                                | Number                  | ≥ 0                                                                    | Reserved at submission              |
| `adjusted`                               | Number                  | signed                                                                 | Manual admin adjustments            |
| `lastAdjustedBy`, `lastAdjustmentReason` | ObjectId, String        |                                                                        | Audit-friendly                      |
| `available`                              | Number                  | **virtual** = `allocated + carriedForward + adjusted − used − pending` | Never persisted                     |

**Unique:** `{ employee: 1, leaveType: 1, year: 1 }` (ADR-10).
**Indexes:** `{ employee: 1, year: 1 }` · `{ employee: 1, leaveType: 1 }`.

---

## 16. `leaveapplications`

| Field                                        | Type                    | Constraints                                                                                                      | Notes                              |
| -------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `applicationNo`                              | String                  | required, unique                                                                                                 | `LV-2026-000123` (from `counters`) |
| `employee`                                   | ObjectId → `employees`  | required                                                                                                         |                                    |
| `department`                                 | ObjectId                | required, denormalised                                                                                           |                                    |
| `leaveType`                                  | ObjectId → `leavetypes` | required                                                                                                         |                                    |
| `fromDate`                                   | String `YYYY-MM-DD`     | required                                                                                                         |                                    |
| `toDate`                                     | String `YYYY-MM-DD`     | required, ≥ fromDate                                                                                             |                                    |
| `fromDateObj`, `toDateObj`                   | Date                    | required                                                                                                         | Range queries                      |
| `totalDays`                                  | Number                  | required, > 0                                                                                                    | **Server-computed** (LV-03)        |
| `excludedDates`                              | [String]                |                                                                                                                  | Holidays/weekly offs not counted   |
| `isHalfDay`                                  | Boolean                 | default false                                                                                                    |                                    |
| `halfDaySession`                             | String enum             | `FIRST_HALF`\|`SECOND_HALF`                                                                                      |                                    |
| `reason`                                     | String                  | required, 10–1000                                                                                                |                                    |
| `documentFileId`                             | ObjectId                | optional                                                                                                         |                                    |
| `status`                                     | String enum             | `PENDING_MANAGER`\|`REJECTED_MANAGER`\|`PENDING_ADMIN`\|`APPROVED`\|`REJECTED_ADMIN`\|`CANCELLED`                |                                    |
| `currentStep`                                | Number                  | 0-based index into `approvalSteps`                                                                               | ADR-09                             |
| `approvalSteps`                              | [Object]                | `{step, approverRole, approver, decision: PENDING\|APPROVED\|REJECTED\|SKIPPED, comment, assignedAt, decidedAt}` | Immutable append                   |
| `managerDecision`                            | Object                  | convenience projection `{by, at, decision, comment}`                                                             |                                    |
| `adminDecision`                              | Object                  | convenience projection                                                                                           |                                    |
| `balanceReserved`                            | Number                  | days reserved at submission                                                                                      | Release/commit key                 |
| `balanceCommittedAt`                         | Date                    |                                                                                                                  |                                    |
| `cancelledBy`, `cancelledAt`, `cancelReason` |                         |                                                                                                                  |                                    |
| `attendanceBackfilledAt`                     | Date                    |                                                                                                                  | Idempotency for backfill           |
| `rosterConflictRaised`                       | Boolean                 | default false                                                                                                    |                                    |

**Indexes:** `{ employee: 1, status: 1, fromDateObj: -1 }` · `{ status: 1, createdAt: -1 }` ·
`{ department: 1, status: 1 }` · `{ fromDateObj: 1, toDateObj: 1 }` (overlap queries) ·
`{ 'approvalSteps.approver': 1, status: 1 }` (my-approvals queue) · `{ applicationNo: 1 }` unique.

---

## 17. `holidays`

| Field        | Type                | Constraints                        | Notes                            |
| ------------ | ------------------- | ---------------------------------- | -------------------------------- |
| `name`       | String              | required                           | "Diwali"                         |
| `date`       | String `YYYY-MM-DD` | required                           |                                  |
| `dateObj`    | Date                | required                           |                                  |
| `year`       | Number              | derived                            | Reporting                        |
| `type`       | String enum         | `PUBLIC`\|`RESTRICTED`\|`OPTIONAL` | `OPTIONAL` = employee may choose |
| `department` | ObjectId            | optional → null means org-wide     |                                  |
| `isPaid`     | Boolean             | default true                       |                                  |
| `isDeleted`  | Boolean             | default false                      |                                  |

**Unique:** `{ date: 1, department: 1 }` (null department = global).
**Indexes:** `{ dateObj: 1 }` · `{ year: 1, department: 1 }`.

---

## 18. `notifications`

| Field            | Type               | Constraints                                                                       | Notes                        |
| ---------------- | ------------------ | --------------------------------------------------------------------------------- | ---------------------------- |
| `recipient`      | ObjectId → `users` | required                                                                          |                              |
| `recipientRole`  | String             | `ADMIN`\|`MANAGER`\|`EMPLOYEE`                                                    | Room routing                 |
| `department`     | ObjectId           | optional                                                                          | Scope filtering              |
| `type`           | String enum        | catalogue in [05-HLD §6](./05-hld-architecture.md#6-notification-event-catalogue) |                              |
| `title`          | String             | required, max 120                                                                 |                              |
| `body`           | String             | required, max 500                                                                 |                              |
| `entityType`     | String             | `ROSTER`\|`LEAVE`\|`ATTENDANCE`\|`CORRECTION`\|`EMPLOYEE`\|`SHIFT`                | Deep-link target             |
| `entityId`       | ObjectId           |                                                                                   |                              |
| `actionUrl`      | String             |                                                                                   | SPA route to open            |
| `meta`           | Object             |                                                                                   | Extra payload for the UI     |
| `priority`       | String enum        | `LOW`\|`NORMAL`\|`HIGH`                                                           |                              |
| `readAt`         | Date               |                                                                                   | `null` = unread              |
| `emailStatus`    | String enum        | `SKIPPED`\|`QUEUED`\|`SENT`\|`FAILED`                                             |                              |
| `idempotencyKey` | String             | **unique**                                                                        | Prevents duplicates (NTF-01) |

**Unique:** `{ idempotencyKey: 1 }`.
**Indexes:** `{ recipient: 1, readAt: 1, createdAt: -1 }` · `{ recipient: 1, createdAt: -1 }` ·
`{ type: 1, createdAt: -1 }` · TTL `{ createdAt: 1 }` with `expireAfterSeconds: 7776000` (90 days).

---

## 19. `auditlogs` (immutable)

| Field                          | Type               | Constraints                         | Notes                            |
| ------------------------------ | ------------------ | ----------------------------------- | -------------------------------- |
| `actor`                        | ObjectId → `users` | optional (system actor = null)      |                                  |
| `actorRole`                    | String             |                                     |                                  |
| `action`                       | String             | required, from enumerated catalogue | e.g. `LEAVE_APPROVED`            |
| `entityType`                   | String             | required                            |                                  |
| `entityId`                     | ObjectId           | required                            |                                  |
| `department`                   | ObjectId           | optional                            | Enables manager-scoped reads     |
| `before`                       | Object             | redacted                            |                                  |
| `after`                        | Object             | redacted                            |                                  |
| `changedFields`                | [String]           |                                     |                                  |
| `reason`                       | String             |                                     | Required for balance adjustments |
| `ip`, `userAgent`, `requestId` | String             |                                     |                                  |
| `at`                           | Date               | required, default now               |                                  |

**No update/delete route.** **Indexes:** `{ entityType: 1, entityId: 1, at: -1 }` · `{ actor: 1, at: -1 }` ·
`{ action: 1, at: -1 }` · `{ department: 1, at: -1 }` · `{ at: -1 }`.

### 19.1 Action catalogue

`USER_LOGIN`, `USER_LOGOUT`, `USER_LOGIN_FAILED`, `TOKEN_REUSE_DETECTED`, `USER_ROLE_CHANGED`,
`USER_PASSWORD_RESET`, `USER_PASSWORD_CHANGED`, `ACCOUNT_DEACTIVATED`, `ACCOUNT_REACTIVATED`,
`DEPARTMENT_CREATED`, `DEPARTMENT_UPDATED`, `DEPARTMENT_DEACTIVATED`,
`EMPLOYEE_CREATED`, `EMPLOYEE_UPDATED`, `EMPLOYEE_DEPT_CHANGED`, `EMPLOYEE_MANAGER_CHANGED`,
`EMPLOYEE_DEACTIVATED`,
`SHIFT_CREATED`, `SHIFT_UPDATED`, `SHIFT_DEACTIVATED`,
`ROSTER_CREATED`, `ROSTER_CELL_UPDATED`, `ROSTER_BULK_UPDATED`, `ROSTER_GENERATED`,
`ROSTER_COPIED`, `ROSTER_PUBLISHED`, `ROSTER_REOPENED`, `ROSTER_ARCHIVED`,
`ATTENDANCE_PUNCH_IN`, `ATTENDANCE_PUNCH_OUT`, `ATTENDANCE_AUTO_CLOSED`, `ATTENDANCE_AUTO_ABSENT`,
`ATTENDANCE_RECOMPUTED`, `ATTENDANCE_LOCKED`,
`CORRECTION_SUBMITTED`, `CORRECTION_APPROVED`, `CORRECTION_REJECTED`, `CORRECTION_CANCELLED`,
`LEAVE_SUBMITTED`, `LEAVE_MANAGER_APPROVED`, `LEAVE_MANAGER_REJECTED`, `LEAVE_APPROVED`,
`LEAVE_REJECTED_ADMIN`, `LEAVE_CANCELLED`, `LEAVE_BALANCE_ADJUSTED`,
`LEAVETYPE_CREATED`, `LEAVETYPE_UPDATED`, `LEAVETYPE_DEACTIVATED`,
`HOLIDAY_CREATED`, `HOLIDAY_UPDATED`, `HOLIDAY_DELETED`,
`SETTINGS_UPDATED`, `REPORT_EXPORTED`, `OVERTIME_APPROVED`.

---

## 20. `orgsettings` (singleton)

```js
{
  _id: "singleton",
  timezone: "Asia/Kolkata",
  weekStartsOn: 1,                    // Monday
  defaultWeeklyOffDays: [0, 6],       // Sun, Sat
  minRestHours: 11,
  punchWindowBeforeMinutes: 60,
  punchWindowAfterMinutes: 240,
  autoAbsentOffsetMinutes: 15,
  missingPunchOutReminderMinutes: 30,
  maxSessionHours: 16,
  halfDayThresholdPercent: 50,
  earlyDepartureThresholdMinutes: 0,
  overtimeThresholdMinutes: 15,
  leaveCarryForwardEnabled: true,
  exportMaxRows: 50000,
  rosterRetentionMonths: 24,
  notificationRetentionDays: 90,
  emailEnabled: false,
  emailEvents: ["LEAVE_SUBMITTED","LEAVE_APPROVED","ROSTER_PUBLISHED"],
  auditRedactionFields: ["passwordHash","token","document"],
  updatedBy: ObjectId
}
```

Cached in memory with a 60-second TTL and explicit invalidation on update.

---

## 21. `counters`

```js
{ _id: "employeeCode", seq: 42 }
{ _id: "leaveApplication:2026", seq: 123 }
```

Increment via `findOneAndUpdate({_id}, {$inc:{seq:1}}, {upsert:true, new:true})` — atomic, no race.

---

## 22. `jobs` (cron state + lock)

```js
{
  _id: "attendance:autoAbsent",
  lockedUntil: Date,
  lastRunAt: Date,
  lastDurationMs: Number,
  lastStatus: "SUCCESS" | "FAILED" | "SKIPPED",
  lastError: String,
  runCount: Number,
  consecutiveFailures: Number
}
```

---

## 23. Index catalogue (spec §13 compliance matrix)

| Spec-required index     | Where implemented                                                              |
| ----------------------- | ------------------------------------------------------------------------------ |
| Employee ID             | `employees.employeeCode` unique · `employees._id`                              |
| Department ID           | `employees.department` · `attendances.department` · `rosterentries.department` |
| Attendance date         | `attendances.dateObj`, `attendances.workDate`                                  |
| Employee and shift date | `rosterentries.{employee,date}` · `attendances.{employee,dateObj}`             |
| Leave status            | `leaveapplications.{status,createdAt}` · `{employee,status,fromDateObj}`       |
| Roster week             | `rosters.{department,weekStart}` unique · `{weekStartDate}`                    |
| Notification recipient  | `notifications.{recipient,createdAt}`                                          |

### 23.1 Duplicate-prevention (unique + compound index) summary

| Collection              | Unique key                             | Prevents                                    |
| ----------------------- | -------------------------------------- | ------------------------------------------- |
| `users`                 | `email`, `employee`                    | duplicate accounts                          |
| `departments`           | `code`, `name`                         | duplicate departments                       |
| `employees`             | `employeeCode`, `email`                | duplicate people                            |
| `shifts`                | `code`, `name`                         | duplicate shifts                            |
| `rosters`               | `{department, weekStart}`              | two rosters for one dept-week               |
| `rosterentries`         | `{roster, employee, date}`             | **double shift assignment on a day**        |
| `rosterversions`        | `{roster, version}`                    | version collision                           |
| `attendances`           | `{employee, workDate}`                 | **duplicate attendance sessions for a day** |
| `attendancecorrections` | `{employee, workDate}` partial on open | **duplicate open correction**               |
| `leavebalances`         | `{employee, leaveType, year}`          | duplicate balance rows                      |
| `leaveapplications`     | `applicationNo`                        | duplicate numbering                         |
| `holidays`              | `{date, department}`                   | duplicate holidays                          |
| `notifications`         | `idempotencyKey`                       | duplicate notifications                     |

---

## 24. Cross-cutting data decisions

1. **Denormalisation is intentional and one-directional** — `department` is copied onto `rosterentries`,
   `attendances`, `leaveapplications`, `attendancecorrections` and `auditlogs` so that every scoped
   query avoids a `$lookup`. Reassignment of an employee does **not** rewrite history (historical rows
   keep the department they were created under).
2. **Snapshots protect history** — `attendances.scheduledStart/End` and `rosterentries.paidMinutes`
   are copies so that editing a shift never rewrites the past (`SFT-07`).
3. **No `$regex` on production collections** — search uses a text index or a prefix-anchored regex only.
4. **Transactions** are required for: employee creation, leave submission, leave final decision,
   correction approval, roster publish. Local dev must use a replica set.
5. **Soft delete** is implemented with a global Mongoose query filter (`isDeleted: false`) plus an
   explicit `withDeleted()` escape hatch used only by admin restore/audit paths.
