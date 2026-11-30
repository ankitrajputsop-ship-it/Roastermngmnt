# 03 — Business Workflow Diagrams

All diagrams are Mermaid and render in any Mermaid-capable viewer. Each diagram is referenced by the
requirement IDs it satisfies so traceability is preserved.

---

## 1. Authentication & token lifecycle

Satisfies `AUTH-01`…`AUTH-06`.

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser (SPA)
    participant API as Express API
    participant DB as MongoDB

    B->>API: POST /auth/login {email, password}
    API->>DB: find user by email (lean, +passwordHash)
    alt user missing OR !isActive OR bcrypt mismatch
        API-->>B: 401 {code: INVALID_CREDENTIALS}
    else valid
        API->>DB: create refreshToken {familyId, hash, expiresAt, ip, ua}
        API-->>B: 200 {accessToken, user, permissions}<br/>Set-Cookie: refresh_token (httpOnly, SameSite=Strict)
    end

    Note over B,API: access token kept in memory only (never localStorage)

    B->>API: GET /employees (Authorization: Bearer ...)
    alt token valid
        API-->>B: 200
    else token expired (401 TOKEN_EXPIRED)
        B->>API: POST /auth/refresh (cookie)
        API->>DB: find token by hash
        alt token not found / expired / already rotated
            API->>DB: revoke ENTIRE family
            API-->>B: 401 TOKEN_REUSE_DETECTED
            Note over B: force logout
        else token valid
            API->>DB: mark rotated, issue NEW token in SAME family
            API-->>B: 200 {accessToken} + rotated cookie
            B->>API: retry original request (once)
        end
    end
```

**Rules**

- One silent refresh attempt per request; a second `401` logs the user out.
- `users.tokenVersion` mismatch inside a valid JWT → `401`, because a role change or deactivation happened.
- Refresh endpoint is rate-limited separately (10/15 min/IP).

---

## 2. Employee onboarding (Admin)

Satisfies `EMP-01`…`EMP-06`, `DEP-06`.

```mermaid
flowchart TD
    A[Admin opens Create Employee] --> B[POST /employees]
    B --> C{Zod validation}
    C -- invalid --> E1[422 VALIDATION_ERROR]
    C -- valid --> D[Service: open MongoDB transaction]
    D --> D1[Resolve department<br/>must be ACTIVE and not deleted]
    D1 --> D2[Resolve reportingManager<br/>must be active, role MANAGER or ADMIN, != self]
    D2 --> D3{Cycle check<br/>walk reportingManager chain}
    D3 -- cycle --> E2[422 CIRCULAR_REPORTING + abort]
    D3 -- ok --> D4[Atomic counter:<br/>next employeeCode EMP-000X]
    D4 --> D5[Create employees doc<br/>status ACTIVE]
    D5 --> D6[Create users doc<br/>role, email, bcrypt temp password, isActive true]
    D6 --> D7[Seed leavebalances for current year<br/>for every ACTIVE leave type]
    D7 --> D8[Audit log EMPLOYEE_CREATED]
    D8 --> D9[Emit notification employee.created -> role:ADMIN]
    D9 --> F[Commit transaction]
    F --> G[201 with employee + generated credentials handoff]
    E2 --> H[Abort transaction - no partial data]
    E1 --> H
```

**Atomicity note:** employee + user + balances are one transaction. A failure at `D7` leaves nothing behind.

---

## 3. Weekly roster lifecycle

Satisfies `RST-01`…`RST-17`, `SFT-08`…`SFT-11`.

```mermaid
stateDiagram-v2
    [*] --> DRAFT: POST /rosters (create empty header for dept+week)
    DRAFT --> DRAFT: PUT /rosters/:id/cells (validated per cell)
    DRAFT --> DRAFT: POST /rosters/:id/copy-previous-week
    DRAFT --> DRAFT: POST /rosters/:id/generate
    DRAFT --> VALIDATING: POST /rosters/:id/validate
    VALIDATING --> DRAFT: errors[] non-empty
    VALIDATING --> READY: errors[] empty, warnings[] allowed
    READY --> PUBLISHED: POST /rosters/:id/publish
    DRAFT --> READY: publish attempted with zero errors
    PUBLISHED --> DRAFT: Admin reopens (version++ , status DRAFT, prior version preserved)
    PUBLISHED --> PUBLISHED: PUT cells -> auto new version + diff notifications
    PUBLISHED --> ARCHIVED: retention job (24 months)
    ARCHIVED --> [*]
```

### 3.1 Publish sequence

```mermaid
sequenceDiagram
    autonumber
    participant A as Admin
    participant API as Roster Service
    participant V as Validator
    participant DB as MongoDB
    participant N as Notification Service
    participant S as Socket.IO

    A->>API: POST /rosters/:id/publish {version}
    API->>DB: load roster header (status, version)
    alt version mismatch
        API-->>A: 409 STALE_ROSTER
    end
    API->>V: validateWeek(rosterId)
    V->>DB: entries + shifts + employees + approved leaves + holidays + orgsettings
    V-->>API: {errors: [], warnings: []}
    alt errors non-empty
        API-->>A: 409 ROSTER_HAS_ERRORS + errors[]
    else clean
        API->>DB: transaction:<br/>status=PUBLISHED, version+1, publishedBy/At<br/>insert rosterversions snapshot
        API->>N: notifyMany(affectedEmployeeUserIds, ROSTER_PUBLISHED)
        N->>DB: insert notifications (idempotencyKey = rosterId:version:userId)
        N->>S: emit to user:{id} rooms
        API-->>A: 200 roster + recipients count
    end
```

### 3.2 Validation rule set (must be identical in generator, cell update and publish)

| Code                    | Blocking         | Rule                                                                               |
| ----------------------- | ---------------- | ---------------------------------------------------------------------------------- |
| `SHIFT_OVERLAP`         | yes              | Two shift instances for one employee with intersecting `[startAt, endAt)` instants |
| `INSUFFICIENT_REST`     | yes              | `nextStartAt − prevEndAt < minRestHours`                                           |
| `EMPLOYEE_ON_LEAVE`     | yes              | Entry date falls inside an `APPROVED` leave range                                  |
| `EMPLOYEE_INACTIVE`     | yes              | Employee `status != ACTIVE` or not in the roster department                        |
| `SHIFT_INACTIVE`        | yes              | Referenced shift is not `ACTIVE`                                                   |
| `UNDER_STAFFED`         | **no** (warning) | `count(shift, date) < shift.minStaffing`                                           |
| `OVER_STAFFED`          | **no** (warning) | `shift.maxStaffing > 0 && count > maxStaffing`                                     |
| `HOLIDAY_OVER_ASSIGNED` | **no** (warning) | Shift assigned on a declared holiday                                               |
| `UNASSIGNED_EMPLOYEE`   | **no** (warning) | Employee has no entry for a date within the week                                   |

> Design decision: under-staffing is a **warning**, not a blocker. Blocking it would make it impossible
> to publish a week where hiring is pending. Over-staffing is likewise a warning — some departments
> intentionally over-cover. Both surface prominently in the UI and in the roster report.

---

## 4. Attendance: punch in / punch out (including night shift)

Satisfies `ATT-01`…`ATT-14`, `ATT-20`.

```mermaid
sequenceDiagram
    autonumber
    participant E as Employee
    participant API as Attendance Service
    participant T as time.js (ORG_TIMEZONE)
    participant DB as MongoDB

    E->>API: POST /attendance/punch-in
    API->>API: resolve employee from token (never from body)
    API->>T: now() = server UTC
    API->>DB: find applicable shift instance for workDate (roster -> default)
    API->>API: guard: window = [start - 60m, end]
    API->>DB: find open session for employee
    alt open session exists
        API-->>E: 409 ALREADY_PUNCHED_IN
    else outside window
        API-->>E: 409 OUTSIDE_PUNCH_WINDOW {allowedFrom, allowedTo}
    else ok
        API->>DB: insert attendancepunches {type: IN, at: serverNow, source: WEB, ip, ua}
        API->>DB: upsert attendances {employee, workDate}<br/>push session {in, out:null}
        API->>API: recompute(day) -> status NOT_STARTED/PRESENT
        API-->>E: 201 {attendance, elapsedHint}
    end

    Note over E,API: ... hours later, worker finishes at 06:05 next calendar day ...

    E->>API: POST /attendance/punch-out
    API->>DB: find open session (may belong to YESTERDAY's workDate)
    alt none
        API-->>E: 409 NO_OPEN_SESSION
    else found, but session age > 16h
        API->>DB: auto close at maxSessionHours, flag AUTO_CLOSED
        API-->>E: 201 with warning AUTO_CLOSED
    else ok
        API->>DB: insert attendancepunches {type: OUT, at: serverNow}
        API->>DB: set session.out, closed=true
        API->>API: recompute(day): workedMinutes, late, early, overtime, status
        API-->>E: 200 attendance with derived flags
    end
```

**Critical implementation note (night shift).** `workDate` is derived from the **shift**, not from the
punch clock:

```
workDate = localDateOf(shiftStartInstant)
if session is open from a previous workDate and now < thatWorkDate's shiftEnd + punchAfterWindow
   -> attribute the OUT to that previous workDate
```

This is why `attendances` has a compound unique index on `(employee, workDate)` and why the
`attendancepunches` row stores **both** `at` (UTC instant) and `workDate` (string, resolved at insert).

---

## 5. Attendance status derivation (decision flow)

Satisfies `ATT-10`, `ATT-11`, `ATT-12`.

```mermaid
flowchart TD
    S([Evaluate employee + workDate]) --> H{Is declared holiday<br/>for dept or global?}
    H -- yes --> HOL[HOLIDAY]
    H -- no --> LEV{Approved leave<br/>covering date?}
    LEV -- yes --> LV[LEAVE]
    LEV -- no --> WO{Weekly off<br/>(pattern or roster OFF)?}
    WO -- yes --> WOF[WEEKLY_OFF]
    WO -- no --> CORR{Open correction request<br/>affecting date?}
    CORR -- yes --> PC[PENDING_CORRECTION]
    CORR -- no --> SESS{Any completed session?}
    SESS -- no --> T1{now > start + grace + autoAbsentOffset?}
    T1 -- no --> NS[NOT_STARTED<br/>never persisted as ABSENT]
    T1 -- yes --> ABS[ABSENT]
    SESS -- yes --> LATE{punchIn > start + grace?}
    LATE -- yes --> L1[LATE]
    LATE -- no --> P1[PRESENT]
    L1 --> HD
    P1 --> HD{workedMinutes < 50% of<br/>scheduled paid minutes?}
    HD -- yes --> HALF[HALF_DAY]
    HD -- no --> KEEP[keep LATE or PRESENT]
    NS -.->|job re-evaluates every 15m| T1
```

**Precedence is fixed** and implemented as an ordered rule table in
[LLD §6](./06-lld-modules.md#6-attendance-status-derivation). `LEAVE` beats everything except holiday
because a holiday inside a leave range is not counted as leave (see `Q4`), so the two never conflict —
but the rule is still explicit to keep behaviour deterministic.

---

## 6. Attendance correction workflow

Satisfies `ATT-17`…`ATT-19`, `AUD-01`.

```mermaid
sequenceDiagram
    autonumber
    participant E as Employee
    participant API as Correction Service
    participant M as Manager
    participant A as Admin
    participant DB as MongoDB

    E->>API: POST /attendance/corrections {workDate, requestedIn, requestedOut, reason}
    API->>DB: load attendance + original values snapshot
    API->>API: guard: no open request for same workDate (409 DUPLICATE_CORRECTION)
    API->>DB: insert request {status: PENDING_MANAGER, originals}
    API->>DB: mark attendance status PENDING_CORRECTION
    API->>M: notify ATTENDANCE_CORRECTION_SUBMITTED
    M->>API: PUT /attendance/corrections/:id/decision {decision: APPROVE, comment}
    API->>API: guard: actor is reportingManager and actor != employee
    API->>DB: transaction:<br/>append approvalSteps entry<br/>insert adjustment punches (source: CORRECTION)<br/>recompute attendance (keep originalValues)<br/>audit CORRECTION_APPROVED
    API->>E: notify CORRECTION_APPROVED
    Note over A: Admin may act on any correction, and is the fallback<br/>when the manager is deactivated (see EC-14)
```

**Rules**

- One open request per employee per work date.
- A correction never edits raw punches; it appends `source: CORRECTION` punches and recomputes.
- Rejection stores the reason and restores the derived status; `originalValues` stays for audit.
- Corrections are the **only** path to changing attendance — there is no direct edit endpoint.

---

## 7. Leave: multi-level approval

Satisfies `LV-01`…`LV-18`.

```mermaid
stateDiagram-v2
    [*] --> PENDING_MANAGER: Employee submits (balance reserved as pending)
    PENDING_MANAGER --> PENDING_ADMIN: Manager APPROVES
    PENDING_MANAGER --> REJECTED_MANAGER: Manager REJECTS (pending released)
    PENDING_ADMIN --> APPROVED: Admin APPROVES (pending -> used, attendance backfilled)
    PENDING_ADMIN --> REJECTED_ADMIN: Admin REJECTS (pending released)
    PENDING_MANAGER --> CANCELLED: Employee cancels (pending released)
    PENDING_ADMIN --> CANCELLED: Employee cancels (pending released)
    APPROVED --> CANCELLED: Admin cancels (used reversed, audited)
    REJECTED_MANAGER --> [*]
    REJECTED_ADMIN --> [*]
    CANCELLED --> [*]
    APPROVED --> [*]
```

### 7.1 Submission sequence

```mermaid
sequenceDiagram
    autonumber
    participant E as Employee
    participant API as Leave Service
    participant C as Day Calculator
    participant DB as MongoDB
    participant M as Manager
    participant A as Admin

    E->>API: POST /leaves {leaveTypeId, fromDate, toDate, reason, documentId?}
    API->>C: computeLeaveDays(fromDate, toDate, leaveType, weeklyOffs, holidays)
    C-->>API: {totalDays, excludedDates[]}
    API->>API: guard: totalDays > 0 after exclusion (422 NO_WORKING_DAYS)
    API->>API: guard: no overlapping non-rejected/non-cancelled application (409 OVERLAPPING_LEAVE)
    API->>API: guard: available = allocated + cf - used - pending >= totalDays (422 INSUFFICIENT_BALANCE)
    API->>API: guard: totalDays <= leaveType.maxDaysPerRequest (422 MAX_DAYS_EXCEEDED)
    API->>API: guard: document required? (422 DOCUMENT_REQUIRED)
    API->>API: resolve step 1 approver = reportingManager;<br/>if none or == self then ADMIN (ESCALATED)
    API->>DB: transaction:<br/>insert leaveapplication {status: PENDING_MANAGER, approvalSteps[2]}<br/>increment leavebalance.pending<br/>audit LEAVE_SUBMITTED
    API->>M: notify LEAVE_SUBMITTED (socket + email if enabled)
    API-->>E: 201 application

    M->>API: PUT /leaves/:id/manager-decision {decision: APPROVE, comment}
    API->>API: guards: assertManagerOf, assertNotSelf, status == PENDING_MANAGER
    API->>DB: transaction:<br/>close step 1, activate step 2<br/>status PENDING_ADMIN<br/>audit LEAVE_MANAGER_APPROVED
    API->>A: notify LEAVE_PENDING_FINAL
    API->>E: notify LEAVE_MANAGER_APPROVED

    A->>API: PUT /leaves/:id/final-decision {decision: APPROVE, comment}
    API->>API: guard: status == PENDING_ADMIN
    API->>DB: transaction:<br/>close step 2<br/>status APPROVED<br/>balance.pending -= d, balance.used += d<br/>upsert attendances = LEAVE for each workDate<br/>audit LEAVE_APPROVED
    API->>E: notify LEAVE_APPROVED (final)
```

### 7.2 Side effects of final approval

| Side effect      | Detail                                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Balance          | `pending -= days`, `used += days`, in the same transaction                                                                                                                     |
| Attendance       | For each **non-excluded** work date: upsert `attendances` to `LEAVE` with `leaveApplicationId`                                                                                 |
| Roster           | Any published roster entry on those dates is flagged `conflict: EMPLOYEE_ON_LEAVE`; Admin receives `ROSTER_CONFLICT_FROM_LEAVE` and the under-staffing warning is recalculated |
| Shift assignment | Future roster generation must skip these dates (`SFT-10`)                                                                                                                      |
| Notifications    | Employee (final), Manager (informational)                                                                                                                                      |

---

## 8. Notification fan-out

Satisfies `NTF-01`…`NTF-05`.

```mermaid
flowchart LR
    EV[Domain event emitted<br/>e.g. leave.approved] --> N1[Notification Service]
    N1 --> G{Resolve recipients<br/>by event + scope}
    G --> P1[(insert notifications<br/>idempotencyKey unique)]
    P1 --> S1[Socket emit<br/>user:{id} / role:ADMIN]
    P1 --> Q1{Channel enabled<br/>for event class?}
    Q1 -- yes --> AD[Channel Adapter]
    AD --> C1[ConsoleChannel - dev]
    AD --> C2[SMTPChannel - prod]
    Q1 -- no --> DONE[stop]
    AD -.->|failure is logged,<br/>never thrown| DONE
```

**Recipient resolution table**

| Event                                 | Recipients                                          |
| ------------------------------------- | --------------------------------------------------- |
| `ROSTER_PUBLISHED`                    | every employee with ≥1 entry in the new version     |
| `SHIFT_CHANGED`                       | only employees whose entry changed between versions |
| `LEAVE_SUBMITTED`                     | step-1 approver                                     |
| `LEAVE_MANAGER_APPROVED` / `REJECTED` | employee + (on approve) all Admin users             |
| `LEAVE_APPROVED` / `REJECTED_ADMIN`   | employee + step-1 approver                          |
| `CORRECTION_SUBMITTED`                | reporting manager (+ Admin if escalated)            |
| `CORRECTION_DECIDED`                  | employee                                            |
| `MISSING_PUNCH_OUT`                   | the employee with the open session                  |
| `ROSTER_CONFLICT_FROM_LEAVE`          | all Admin users                                     |

**Idempotency key format:** `<eventType>:<entityId>:<versionOrStep>:<userId>`. A duplicate-key error is
swallowed (not retried) because the notification already exists.

---

## 9. Scheduled jobs

Satisfies `SYS-02`, `SYS-03`, `ATT-06`, `ATT-12`, `NTF-05`.

```mermaid
flowchart TD
    CRON[node-cron tick] --> LOCK{jobs collection:<br/>acquire lock for jobId}
    LOCK -- held by another instance --> SKIP[skip this tick]
    LOCK -- acquired --> RUN[execute job]
    RUN --> OK[update jobState: lastRunAt, duration, SUCCESS]
    RUN --> FAIL[update jobState: lastError, FAILED] --> ALERT[log error + Admin notification]
    OK --> REL[release lock]
    FAIL --> REL
```

| Job                             | Schedule       | Behaviour                                                                                                                        |
| ------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `attendance:materialize`        | `30 0 * * *`   | Creates `NOT_STARTED` attendance rows for employees expected to work today (skips leave/holiday/off) so the day view is complete |
| `attendance:autoAbsent`         | `*/15 * * * *` | Marks `ABSENT` where `now > start + grace + autoAbsentOffset` and no session/leave/holiday/off. Never before.                    |
| `attendance:closeStaleSessions` | `0 * * * *`    | Closes sessions older than `maxSessionHours`, sets `AUTO_CLOSED`, notifies employee                                              |
| `notify:missingPunchOut`        | `*/30 * * * *` | Reminds employees whose session passed `shiftEnd + reminderOffset`; `reminderSentAt` prevents repeats                            |
| `leave:yearRollover`            | `0 0 1 1 *`    | Computes carry-forward into new-year balances using the cap                                                                      |
| `token:purgeExpired`            | `0 2 * * *`    | Deletes expired/revoked refresh tokens                                                                                           |
| `roster:archive`                | `0 3 1 * *`    | Archives rosters older than retention window                                                                                     |
| `job:healthDigest`              | `0 8 * * 1`    | Weekly Admin digest of job failures                                                                                              |

---

## 10. Cross-module integration map

```mermaid
flowchart LR
    DEP[Departments] --> EMP[Employees]
    EMP --> USR[Users/Auth]
    SFT[Shifts] --> RST[Rosters]
    EMP --> RST
    RST --> ATT[Attendance]
    LV[Leave] --> ATT
    HOL[Holidays] --> ATT
    HOL --> LV
    ATT --> CORR[Corrections]
    CORR --> ATT
    LV --> RST
    RST --> NTF[Notifications]
    LV --> NTF
    ATT --> NTF
    ATT --> RPT[Reports]
    LV --> RPT
    RST --> RPT
    RPT --> EXP[CSV / XLSX]
    ALL[(all modules)] --> AUD[Audit Logs]
    ALL --> DSH[Dashboards]
```

**Integration contracts that must not be violated**

1. Roster → Attendance: attendance **reads** the roster to determine the expected shift. It never writes to the roster.
2. Leave → Attendance: approval writes `LEAVE` attendance rows; attendance never decides leave.
3. Leave → Roster: leave creates roster **conflicts**, it never mutates a published roster automatically (an Admin must resolve).
4. Attendance → Corrections: corrections write attendance only through the recompute function; no direct field updates.
5. Everything → Audit: audit is write-only from services, read-only from the API.
6. Everything → Notifications: services emit domain events; they never call Socket.IO or Nodemailer directly.
