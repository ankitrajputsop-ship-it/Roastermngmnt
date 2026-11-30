# Workforce Management System (WMS) — Design Documentation Set

**Product:** Enterprise Employee Shift, Attendance & Leave Management System
**Codename:** `wms` (roastermngmt workspace)
**Doc version:** 1.0
**Status:** Phase 1 & 2 deliverables — awaiting sign-off before Phase 3 (implementation)
**Prepared by:** Solution architecture track (Architect / PM / UI-UX / Full-stack)

---

## 1. Purpose of this documentation set

The source specification (17 sections) demands that **no code is written** until the following are produced:

> Complete SRS, functional requirements, non-functional requirements, role & permission matrix,
> business workflow diagrams, database schema design, HLD architecture, LLD module design,
> complete frontend folder structure, complete backend folder structure, API endpoint list,
> development roadmap, plus an identification of missing business rules and edge cases.

This folder is that deliverable. It is written to be **decision-complete**: an implementer should be
able to open any document and build the module without making architecture decisions of their own.

---

## 2. Document index

| #   | Document                                                     | Contents                                                                           | Spec section |
| --- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------ |
| 00  | `README.md` (this file)                                      | Index, glossary, decision log, open questions                                      | §1, §17      |
| 01  | [01-srs.md](./01-srs.md)                                     | Scope, actors, functional requirements (FR-_), non-functional requirements (NFR-_) | §1–§17       |
| 02  | [02-roles-and-permissions.md](./02-roles-and-permissions.md) | Role matrix, permission codes, department-scope authorization rules                | §2, §14      |
| 03  | [03-workflows.md](./03-workflows.md)                         | Business workflow & sequence diagrams (Mermaid)                                    | §6, §7, §11  |
| 04  | [04-database-design.md](./04-database-design.md)             | ER diagram, 20 collections with fields, indexes, constraints                       | §13          |
| 05  | [05-hld-architecture.md](./05-hld-architecture.md)           | Component architecture, layers, realtime, jobs, security, deployment               | §14, §16     |
| 06  | [06-lld-modules.md](./06-lld-modules.md)                     | Module internals, service contracts, algorithms, guard clauses                     | §16          |
| 07  | [07-folder-structure.md](./07-folder-structure.md)           | Backend and frontend directory trees with responsibilities                         | §15, §16     |
| 08  | [08-api-specification.md](./08-api-specification.md)         | Full REST endpoint list, payloads, status codes, socket events                     | §8–§13       |
| 09  | [09-development-roadmap.md](./09-development-roadmap.md)     | 11 phases, deliverables, test gates, exit criteria, risk register                  | §16          |
| 10  | [10-edge-cases-and-rules.md](./10-edge-cases-and-rules.md)   | 41 missing business rules resolved, 60 edge cases, compliance checklist            | §17          |

**Recommended reading order for implementers:** `01` → `02` → `04` → `03` → `05` → `06` → `08` → `09`.
`10-edge-cases-and-rules.md` **must** be read before implementing attendance and leave — it holds the
resolutions for every rule the source specification leaves ambiguous.

---

## 3. Glossary

| Term                      | Meaning                                                                                                                                              |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Work Date**             | The business date an attendance record belongs to. For night shifts this is the **shift start date**, not the calendar date of punch-out.            |
| **Shift Instance**        | A concrete occurrence of a shift for an employee on a specific work date, with resolved absolute `startAt`/`endAt` instants.                         |
| **Roster**                | A department's assignment of shifts/off-days to employees for one ISO week (Mon–Sun). Exists in `DRAFT` and `PUBLISHED` states with version history. |
| **Punch Session**         | An immutable pair of raw `IN`/`OUT` events.                                                                                                          |
| **Attendance Record**     | The derived daily record (one per employee per work date) computed from punches + roster + leave + holidays.                                         |
| **Grace Period**          | Minutes after shift start before an arrival is classified `LATE`.                                                                                    |
| **Rest Period**           | Minimum hours required between the end of one shift and the start of the next.                                                                       |
| **Department Scope**      | The set of employees a Manager is authorized to read/write. Resolved server-side from `employees.reportingManager` / `departments.manager`.          |
| **Effective Permission**  | `rolePermissions[role] ∩ userOverrides`, evaluated with department scope.                                                                            |
| **Business Day Boundary** | Configurable cut-off (default: shift-based, not 00:00) used to attribute punches to a work date.                                                     |

---

## 4. Architecture Decision Log (ADR-lite)

Each decision is binding for implementation. Rationale is recorded so the decision is not re-litigated.

| ID         | Decision                                                                                                                                                                                                                                    | Rationale / Trade-off                                                                                                                                 | Rejected alternative                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **ADR-01** | **Monorepo** with `client/` + `server/` and shared enum/constant definitions duplicated deliberately (no shared build package in v1).                                                                                                       | Keeps toolchain simple (Vite + Node) and avoids a third build step. Duplication is limited to ~2 files of enums.                                      | pnpm workspace + `packages/shared` (adds build complexity for 1 dev).                                          |
| **ADR-02** | **Layered backend**: `routes → validators → controllers → services → models`. Controllers contain no business logic; services contain no `req`/`res`.                                                                                       | Testable services, uniform error handling, clean permission guards.                                                                                   | Fat controllers (untestable).                                                                                  |
| **ADR-03** | **Access token = JWT in memory (client), 15 min TTL. Refresh token = opaque random 256-bit value in `httpOnly` + `SameSite=Strict` cookie, 7-day TTL, rotated on every use with reuse-detection.**                                          | Access token never touches `localStorage` (XSS-safe). Rotation + family revocation detects theft.                                                     | Long-lived JWT in localStorage (XSS-exfiltratable); server sessions (spec mandates JWT).                       |
| **ADR-04** | **All timestamps stored as UTC `Date`**. A single `ORG_TIMEZONE` (default `Asia/Kolkata`) converts to/from local. `workDate` is stored as a **string `YYYY-MM-DD`** plus a UTC-midnight `Date` for range queries.                           | Avoids the classic "shift crossing midnight" and DST bugs. `YYYY-MM-DD` string is stable for unique indexes.                                          | Storing local dates as `Date` (ambiguous, timezone-fragile).                                                   |
| **ADR-05** | **Two-tier attendance model**: immutable `attendancepunches` (append-only raw events) + derived `attendances` (one doc per employee per work date).                                                                                         | Satisfies "store the original attendance records" + "audit trail for every modification" without mutating source truth. Recompute is always possible. | Single mutable attendance doc (loses original values).                                                         |
| **ADR-06** | **Roster split into header + entries + version snapshots**: `rosters` (week header, status, version), `rosterentries` (one doc per employee per date, unique index), `rosterversions` (full JSON snapshot per publish).                     | Per-date unique index prevents duplicate assignments; snapshots give cheap revision history and diff-based notifications.                             | Single roster doc with embedded 7×N matrix (large, concurrency-conflict-prone, no per-cell unique constraint). |
| **ADR-07** | **Night-shift overlap & rest validation runs on resolved absolute instants**, never on `HH:mm` strings.                                                                                                                                     | `22:00→06:00` must compare correctly against the following day's `06:00→14:00`.                                                                       | String comparison (silently wrong).                                                                            |
| **ADR-08** | **Absent marking is a scheduled job** (`node-cron`, every 15 min, idempotent, guarded by a `joblocks` document) that only marks `ABSENT` when `now > shiftStart + grace + autoAbsentOffsetMinutes`. Never a blanket midnight sweep.         | Directly satisfies "Do not automatically mark an employee absent before their assigned shift and applicable grace period have passed."                | Midnight bulk update (violates the rule for evening/night shifts).                                             |
| **ADR-09** | **Multi-level leave approval is a generic `approvalSteps[]` array on the application**, seeded from a workflow config (`MANAGER → ADMIN`). v1 has exactly 2 steps but the schema supports N.                                                | Adding a third (e.g. HR Director) is a config change, not a migration.                                                                                | Hard-coded `managerApproved` / `adminApproved` booleans.                                                       |
| **ADR-10** | **Leave balance deduction is deferred to `APPROVED`**, with `pending` reserved at submission time. Available = `allocated + carryForward − used − pending`.                                                                                 | Satisfies "Deduct leave balance only after final approval" while still preventing over-booking.                                                       | Deduct at submission (loses clarity, requires reversal).                                                       |
| **ADR-11** | **Authorization is enforced in three layers**: route-level `requireRole`, service-level `assertDepartmentScope` / `assertSelf`, and query-level scoping (the WHERE clause is built from the actor's scope — never trusted from the client). | Spec §14: "Never trust the role, employee ID, department ID or timestamp supplied by the frontend."                                                   | Middleware-only checks (bypassable via IDOR).                                                                  |
| **ADR-12** | **Socket.IO rooms**: `user:{userId}`, `dept:{departmentId}`, `role:ADMIN`. Notifications are persisted first, then emitted; the client also polls `GET /notifications` on mount and on reconnect.                                           | Socket delivery is best-effort; persistence guarantees no lost notification.                                                                          | Socket-only delivery (lossy).                                                                                  |
| **ADR-13** | **Soft delete everywhere** (`isDeleted` + `deletedAt`) for departments, employees, shifts, leave types. Hard delete is never exposed via API.                                                                                               | Preserves referential integrity for historical attendance/audit data.                                                                                 | Cascade hard delete (destroys history).                                                                        |
| **ADR-14** | **Optimistic concurrency on roster edits** via `If-Match`-style `version` field; conflict → `409`.                                                                                                                                          | Two HR users editing the same week must not silently overwrite.                                                                                       | Last-write-wins (data loss).                                                                                   |
| **ADR-15** | **CSV/Excel exports are streamed** (Node `Readable` + cursor pagination), capped at a configurable max row count with a `413` if exceeded.                                                                                                  | Prevents OOM on monthly attendance exports.                                                                                                           | `find()` + in-memory array.                                                                                    |
| **ADR-16** | **Email is a modular `NotificationChannel` adapter** with `ConsoleChannel` (dev) and `SMTPChannel` (prod), selected by env. In-app is always written first.                                                                                 | Spec §11: "Keep email integration modular."                                                                                                           | Direct Nodemailer calls inside services.                                                                       |
| **ADR-17** | **Tailwind CSS with a design-token layer** (`tailwind.config.js` theme) and a hand-rolled component library in `client/src/components/ui`. No third-party UI kit.                                                                           | Spec §15 demands consistent typography/spacing/colors and reusable components; a kit would fight the required enterprise look.                        | shadcn/MUI (adds override churn; spec says "reusable component architecture").                                 |
| **ADR-18** | **Charts via `recharts`** (declarative, React-native, small).                                                                                                                                                                               | Fits Vite + Tailwind, no canvas imperative code.                                                                                                      | Chart.js/D3 (more boilerplate).                                                                                |
| **ADR-19** | **One `attendances` document per employee per work date** (compound unique index), holding `sessions[]`. Multiple sessions/day supported because break-out/in is common.                                                                    | Supports split shifts and multiple punch pairs without schema churn.                                                                                  | One doc per punch session (aggregation-heavy dashboards).                                                      |
| **ADR-20** | **`employees.employeeCode` is the human ID** (`EMP-0001`), generated server-side from an atomic counter collection, immutable after creation.                                                                                               | Spec asks for an "Employee ID" index and display ID; must be stable and non-guessable-enough.                                                         | Using `_id` (not human friendly) or email (mutable).                                                           |

---

## 5. Open questions (defaults applied — confirm before Phase 4)

The spec is unusually complete, but eight decisions are genuinely business-owned. **Each has a working
default already assumed in these documents**, so development is unblocked. Confirm or override.

| #   | Question                                                              | Default assumed                                                                                                         | Impact if changed                           |
| --- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Q1  | Which timezone is the organization in?                                | `Asia/Kolkata` (single-tenant, one org timezone)                                                                        | `ORG_TIMEZONE` env + seed; no schema change |
| Q2  | Is the work week Mon–Fri with Sat/Sun off, or a rolling 5-of-7?       | Mon–Fri default weekly off, per-employee override (`weeklyOffDays[]`), roster can set explicit `OFF`                    | Generator logic only                        |
| Q3  | What is the minimum rest period between shifts?                       | **11 hours**, configurable in `orgsettings.minRestHours`                                                                | Roster validation threshold                 |
| Q4  | Do weekly offs and holidays inside a leave range count as leave days? | **No** — excluded from `totalDays` (policy flags `excludeHolidays`, `excludeWeeklyOffs` per leave type, default `true`) | Leave day calculator                        |
| Q5  | Is overtime auto-approved for payroll or manager-approved?            | Computed and reported; `overtimeApproved` flag set by Manager/Admin, default `false`                                    | Overtime report filter                      |
| Q6  | Half-day threshold?                                                   | Worked < **50%** of scheduled paid minutes → `HALF_DAY`; configurable `halfDayThresholdPercent`                         | Attendance calculator                       |
| Q7  | Punch window: how early may an employee punch in?                     | **60 min before** shift start; punch-out allowed up to **4 h after** shift end (configurable)                           | Attendance guard                            |
| Q8  | Are leave supporting documents mandatory for Sick/Emergency?          | `requiresDocument` per leave type, seeded `true` for `SL` and `EMERGENCY` for leaves > 2 days                           | Leave validation                            |

---

## 6. Definition of Done (applies to every phase)

A phase is complete only when **all** of these hold:

1. Backend endpoints implemented with Zod request validation and centralized error mapping.
2. Every endpoint covered by an integration test (Supertest) including **one negative authorization test**
   (Employee attempting an Admin action → `403`) and **one department-scope test** (ManagerA reading ManagerB data → `403`).
3. Authorization enforced at route **and** service layer per ADR-11.
4. Audit log entry written for every state-changing action on auditable entities.
5. Frontend screens implemented with loading skeleton, empty state, error state, and responsive layout.
6. Manual end-to-end walkthrough of the module's primary workflow recorded in `docs/phase-<n>-walkthrough.md`.
7. No `console.log` in shipped code; structured logger used.
8. OpenAPI-style endpoint docs in `08-api-specification.md` updated to match reality.
