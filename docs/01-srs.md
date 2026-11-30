# 01 — Software Requirements Specification (SRS)

**Project:** Enterprise Employee Shift, Attendance & Leave Management System (WMS)
**Version:** 1.0 · **Status:** Baseline for Phase 3 implementation
**Normative language:** `MUST` / `MUST NOT` = binding; `SHOULD` = strong recommendation; `MAY` = optional.

---

## 1. Introduction

### 1.1 Purpose

Define the complete functional and non-functional behaviour of a multi-tenant-ready, single-organization
workforce management platform covering **departments, employees, shifts, weekly rosters, attendance
(punch in/out, corrections), multi-level leave approval, notifications, reports, and audit**.

### 1.2 Scope of the system

**In scope**

- Authentication with access + refresh tokens, three roles, department-level data authorization.
- Department & employee master data, reporting-manager hierarchy (one level of management in v1).
- Shift templates with cross-midnight support, grace, break, staffing bounds, rest-period rules.
- Weekly roster planning (Mon–Sun) with draft/publish, versioning, conflict & staffing validation.
- Attendance capture from server-timestamped punches, derived daily records, corrections workflow.
- Leave types, balances, applications, 2-step (N-step capable) approval, calendar, shortage impact.
- In-app notifications (real-time) with a modular email adapter.
- Reports/analytics with CSV + XLSX export.
- Audit logging for all auditable state changes.
- The three role-specific dashboards.

**Out of scope for v1** (explicitly deferred, schema kept compatible)

- Payroll computation and salary disbursement.
- Biometric device / hardware terminal integration (punch API is designed to accept it later).
- Multi-organization tenancy (single org; `orgId` reserved).
- Native mobile apps (responsive PWA-grade web only).
- SSO / OAuth2 / LDAP, MFA.
- Shift bidding / employee-initiated swap requests (roster is admin-planned).
- Geofencing and selfie-based attendance.

### 1.3 Definitions

See [README §3 Glossary](./README.md#3-glossary).

### 1.4 Actors

| Actor                    | Description                                                                                             | Identity                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| **Admin / HR**           | Full-system control. Manages master data, rosters, final leave approval, reports, audit.                | `users.role = ADMIN`                          |
| **Manager**              | Department-scoped supervisor. First-level leave approval, attendance oversight, correction review.      | `users.role = MANAGER`, linked `employee` doc |
| **Employee**             | Self-service only. Punches, applies leave, views own data, raises corrections.                          | `users.role = EMPLOYEE`                       |
| **System / Scheduler**   | Non-human actor: cron jobs marking absence, sending reminders, expiring tokens, closing stale sessions. | internal                                      |
| **Notification Service** | Fan-out actor: persists then emits notifications + optional email.                                      | internal                                      |

### 1.5 Operating environment

- Node.js 20 LTS, Express 4, MongoDB 6/7 (replica set recommended for transactions), React 18 + Vite 5.
- Browsers: last 2 versions of Chrome, Edge, Firefox, Safari; minimum viewport 360 px.

---

## 2. Functional requirements

Requirement ID scheme: `<MODULE>-<nn>`. Priority: **M** = Must (v1), **S** = Should, **C** = Could.

### 2.1 Authentication & session (`AUTH`)

| ID      | Requirement                                                                                                                                                               | Pri | Acceptance criteria                                                                                   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ----------------------------------------------------------------------------------------------------- |
| AUTH-01 | Users authenticate with email + password; password verified with bcrypt (cost 12).                                                                                        | M   | Wrong password → `401` with generic message (no user enumeration).                                    |
| AUTH-02 | Successful login returns a short-lived JWT access token (15 min) and sets a rotating refresh token in an `httpOnly`, `SameSite=Strict`, `Secure`(prod) cookie.            | M   | Access token expires → single silent refresh succeeds; client retries original request once.          |
| AUTH-03 | Refresh tokens are single-use; reuse of a rotated token revokes the entire token family and forces re-login.                                                              | M   | Replaying an old refresh cookie → `401 TOKEN_REUSE_DETECTED`, all sessions for that user invalidated. |
| AUTH-04 | Logout revokes the current refresh family and clears the cookie.                                                                                                          | M   | Subsequent refresh → `401`.                                                                           |
| AUTH-05 | Deactivated employees MUST NOT authenticate; their active refresh families are revoked immediately.                                                                       | M   | Deactivate user while logged in → next refresh `401`, socket disconnected.                            |
| AUTH-06 | Access token payload MUST contain `sub` (userId), `role`, `employeeId`, `departmentId`, `ver` (token version) and MUST NOT contain secrets or personal data beyond these. | M   | Payload inspected in tests.                                                                           |
| AUTH-07 | Failed-login throttling: 5 failures / 15 min per email+IP → temporary lock with `429`.                                                                                    | M   | 6th attempt within window → `429`.                                                                    |
| AUTH-08 | `GET /auth/me` returns the resolved identity (user + employee + department + permissions) so the SPA can bootstrap without trusting client state.                         | M   | Response drives client route guards.                                                                  |
| AUTH-09 | Password change (self-service) requires current password, revokes all refresh tokens except the issuing one.                                                              | S   |                                                                                                       |

### 2.2 Department management (`DEP`)

| ID     | Requirement                                                                                                                                                                                                    | Pri | Acceptance criteria                                                            |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------------------------------ |
| DEP-01 | The system MUST be seeded with 5 departments: `IT`, `HR`, `Finance`, `Operations`, `Procurement`.                                                                                                              | M   | Seed script creates exactly these with codes `IT`, `HR`, `FIN`, `OPS`, `PROC`. |
| DEP-02 | Admin can create a department with name, unique code, optional head, optional manager, description.                                                                                                            | M   | Duplicate code → `409`.                                                        |
| DEP-03 | Admin can edit name, code (guarded), head, manager, description.                                                                                                                                               | M   | Code change blocked if roster/attendance history exists → `409` with reason.   |
| DEP-04 | Admin can deactivate a department. Deactivation MUST be rejected while active employees or an open roster exist.                                                                                               | M   | Deactivate with 1 active employee → `409 DEPARTMENT_NOT_EMPTY`.                |
| DEP-05 | Department list returns computed `employeeCount` (active only) and status.                                                                                                                                     | M   | Count excludes deactivated employees.                                          |
| DEP-06 | Every employee MUST belong to exactly one active department at a time.                                                                                                                                         | M   | Employee creation without a valid department → `422`.                          |
| DEP-07 | A department MAY have one `manager` (the manager role owner) and one `head` (may be a different, senior person). Managers only see departments where they are manager or the reporting manager of ≥1 employee. | M   | Scope resolver honours both relationships.                                     |

### 2.3 Employee management (`EMP`)

| ID     | Requirement                                                                                                                                                                    | Pri | Acceptance criteria                                                                 |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | ----------------------------------------------------------------------------------- |
| EMP-01 | Admin can create an employee: `firstName, lastName, email, employeeCode(auto), department, designation, reportingManager, joinDate, weeklyOffDays, role`.                      | M   | `employeeCode` auto-generated `EMP-0001`, immutable.                                |
| EMP-02 | Creating an employee atomically creates the linked `users` document (role, email, hashed temp password) and seeds the current-year `leavebalances` for all active leave types. | M   | All-or-nothing; a partial failure leaves no orphan employee (transaction).          |
| EMP-03 | Admin can update profile fields, reassign department, reassign reporting manager. Both actions are audited.                                                                    | M   | Reassignment writes `auditlogs` with before/after.                                  |
| EMP-04 | Admin can deactivate an employee (soft). Deactivated employees cannot log in and disappear from active rosters/dashboards.                                                     | M   | Status `INACTIVE`, `users.isActive=false`.                                          |
| EMP-05 | Reactivation is possible and restores login.                                                                                                                                   | S   |                                                                                     |
| EMP-06 | Reporting manager MUST be an active `MANAGER`-or-`ADMIN`-role employee, and MUST NOT be the employee themselves.                                                               | M   | Self-reference → `422 CIRCULAR_REPORTING`.                                          |
| EMP-07 | Reporting-manager cycles MUST be prevented (A→B→A).                                                                                                                            | M   | Cycle detection rejects with `422`.                                                 |
| EMP-08 | Employee list supports search (name/code/email), department filter, role filter, status filter, pagination, sort.                                                              | M   | Server-side pagination; default 20/page, max 100.                                   |
| EMP-09 | Bulk import via CSV (admins only) with row-level validation report.                                                                                                            | C   | Invalid rows reported, valid rows committed only if `dryRun=false` and zero errors. |
| EMP-10 | Employee cannot edit their own department, manager, role, or employeeCode via self-service APIs.                                                                               | M   | Self-update endpoint accepts only `phone`, `address`, `emergencyContact`, `avatar`. |

### 2.4 Shift management (`SFT`)

| ID     | Requirement                                                                                                                           | Pri | Acceptance criteria                                                              |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------- | --- | -------------------------------------------------------------------------------- |
| SFT-01 | Seed 3 shifts: **A – Morning 06:00–14:00**, **B – Evening 14:00–22:00**, **C – Night 22:00–06:00 (+1 day)**.                          | M   | Seeded with `code` `A`, `B`, `C` and `crossesMidnight=true` for C.               |
| SFT-02 | Admin can configure name, code, startTime, endTime, breakDuration (min), gracePeriod (min), minStaffing, maxStaffing, status, colour. | M   | Fields validated; `endTime == startTime` → `422`.                                |
| SFT-03 | Total shift duration MUST be computed as `(end − start + 24h if crosses midnight) − break`.                                           | M   | Shift C → 8 h gross, 7 h paid with 60 min break.                                 |
| SFT-04 | `crossesMidnight` MUST be derived server-side from `startTime > endTime`, never accepted from the client.                             | M   | Client-supplied flag ignored.                                                    |
| SFT-05 | `minStaffing ≤ maxStaffing`, both ≥ 0 and ≤ 500; `maxStaffing` may be 0 = unlimited.                                                  | M   | Invalid → `422`.                                                                 |
| SFT-06 | Admin can deactivate a shift only if it is not referenced by a `DRAFT`/`PUBLISHED` roster for a current or future week.               | M   | `409 SHIFT_IN_USE`.                                                              |
| SFT-07 | Edits to a shift's time MUST NOT retroactively alter historical attendance records (they snapshot `scheduledStart/End`).              | M   | Existing attendance keeps original schedule values.                              |
| SFT-08 | System MUST prevent overlapping shift assignments for the same employee on resolved absolute time, including cross-midnight.          | M   | C(Mon) + A(Tue) overlap detected → `409 SHIFT_OVERLAP`.                          |
| SFT-09 | System MUST enforce a configurable minimum rest period (default 11 h) between consecutive shift instances.                            | M   | C(Mon) ends 06:00 Tue, A(Tue) starts 06:00 → 0 h rest → `409 INSUFFICIENT_REST`. |
| SFT-10 | System MUST reject assigning a shift to an employee with approved leave covering that work date.                                      | M   | `409 EMPLOYEE_ON_LEAVE`.                                                         |
| SFT-11 | System MUST support weekly offs (per-employee pattern + explicit roster `OFF`) and holidays.                                          | M   | `OFF` and `HOLIDAY` are roster entry types.                                      |

### 2.5 Weekly roster management (`RST`)

| ID     | Requirement                                                                                                                                                                                | Pri | Acceptance criteria                                                             |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | ------------------------------------------------------------------------------- | ------- | ------ |
| RST-01 | Admin selects department + week-start date (must be a Monday) and gets/creates a roster header.                                                                                            | M   | Non-Monday → `422`; auto-snaps with `?snap=true`.                               |
| RST-02 | Roster grid displays Mon–Sun columns × employees rows with each day's assignment (shift code, `OFF`, or `HOLIDAY`).                                                                        | M   | Grid aligns days to work dates in `ORG_TIMEZONE`.                               |
| RST-03 | Admin can set/change a single cell (employee × date) assignment.                                                                                                                           | M   | Cell-level `PUT`; returns conflict list if invalid.                             |
| RST-04 | Admin can assign multiple employees to the same shift on the same date (bulk cell update).                                                                                                 | M   | Bulk endpoint accepts `{employeeIds[], date, shiftId}`.                         |
| RST-05 | Roster supports drag-and-drop of a shift chip to another cell (frontend) backed by the same cell API.                                                                                      | S   | Drop → optimistic update → revert on `409`.                                     |
| RST-06 | Filters: department, employee, shift.                                                                                                                                                      | M   | Server-side filtered matrix response.                                           |
| RST-07 | "Copy previous week" clones the prior week's entries into the target draft, preserving relative day offsets.                                                                               | M   | Copies `OFF`/shift; re-runs validations; reports conflicts.                     |
| RST-08 | "Generate roster" auto-assigns shifts using staffing requirements (min/max per shift), employee weekly-off pattern, and leave/holiday exclusions, balancing shift counts fairly.           | M   | Deterministic given same inputs; returns warnings for unfillable slots.         |
| RST-09 | Generated rosters are always saved as `DRAFT`. Automatic publishing is forbidden.                                                                                                          | M   | Generation response has `status: "DRAFT"`.                                      |
| RST-10 | Saving a roster MUST detect and report: shift conflicts (overlap), rest violations, approved-leave assignments, under-staffing (<min) and over-staffing (>max).                            | M   | Response contains `errors[]` (blocking) and `warnings[]` (non-blocking).        |
| RST-11 | Draft MUST be publishable only when zero blocking errors exist.                                                                                                                            | M   | Publish with errors → `409 ROSTER_HAS_ERRORS`.                                  |
| RST-12 | Publishing sets status `PUBLISHED`, stamps publisher/time, creates a `rosterversions` snapshot, bumps `version`, and notifies every affected employee.                                     | M   | Each employee receives exactly one `ROSTER_PUBLISHED` notification per publish. |
| RST-13 | Editing a **published** roster is allowed and produces a **new version** with a full revision snapshot; changed employees receive `SHIFT_CHANGED` notifications containing old→new.        | M   | Unchanged employees receive no notification.                                    |
| RST-14 | Roster revision history is retrievable per week with version number, actor, timestamp, and entry diff summary.                                                                             | M   | `GET /rosters/:id/versions`.                                                    |
| RST-15 | The roster MUST be the source of truth for which shift applies to an employee on a work date; attendance resolves the applicable shift from the roster, else the employee's default shift. | M   | Attendance shows `shiftSource: ROSTER                                           | DEFAULT | NONE`. |
| RST-16 | Concurrent edits are protected by optimistic concurrency (`version` mismatch → `409 STALE_ROSTER`).                                                                                        | M   |                                                                                 |
| RST-17 | Roster weeks older than a configurable retention (default 24 months) are archived, not deleted.                                                                                            | C   |                                                                                 |

### 2.6 Attendance (`ATT`)

| ID     | Requirement                                                                                                                                                                                                                             | Pri | Acceptance criteria                                              |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ---------------------------------------------------------------- |
| ATT-01 | Employee punches **IN**; server records `punchedAt = server now (UTC)`, `source = WEB`, client IP/UA.                                                                                                                                   | M   | Client-supplied timestamps are ignored entirely.                 |
| ATT-02 | Duplicate punch-IN without an intervening punch-OUT MUST be rejected.                                                                                                                                                                   | M   | `409 ALREADY_PUNCHED_IN`.                                        |
| ATT-03 | Punch-OUT without an open session MUST be rejected.                                                                                                                                                                                     | M   | `409 NO_OPEN_SESSION`.                                           |
| ATT-04 | Punch-OUT closes the open session; the day's record recomputes worked minutes, status, late/early/OT flags.                                                                                                                             | M   | Recompute is deterministic and idempotent.                       |
| ATT-05 | Punch-IN is permitted from `shiftStart − punchWindowBeforeMinutes` (default 60) until `shiftEnd`. Outside the window → `409 OUTSIDE_PUNCH_WINDOW` with the allowed range.                                                               | M   |                                                                  |
| ATT-06 | Punch-OUT is permitted up to `shiftEnd + punchWindowAfterMinutes` (default 240); sessions open longer than `maxSessionHours` (default 16) are auto-closed by a job and flagged `AUTO_CLOSED`.                                           | M   |                                                                  |
| ATT-07 | Late classification: `punchedInAt > shiftStart + graceMinutes`.                                                                                                                                                                         | M   | Grace respected; `lateMinutes` stored.                           |
| ATT-08 | Early departure: `punchedOutAt < shiftEnd − earlyDepartureThresholdMinutes` (default 0 = any early).                                                                                                                                    | M   | `earlyMinutes` stored.                                           |
| ATT-09 | Overtime: `max(0, workedMinutes − scheduledPaidMinutes)` with `overtime` stored in minutes and `overtimeApproved` default `false`.                                                                                                      | M   |                                                                  |
| ATT-10 | Status derivation precedence: `LEAVE` > `HOLIDAY` > `WEEKLY_OFF` > `PENDING_CORRECTION` > `PRESENT` > `LATE` > `HALF_DAY` > `ABSENT`. Implemented exactly as specified in [LLD §6](./06-lld-modules.md#6-attendance-status-derivation). | M   | Table-driven tests for every combination.                        |
| ATT-11 | Half day when `workedMinutes < halfDayThresholdPercent × scheduledPaidMinutes` and status would otherwise be `PRESENT`/`LATE` with at least one session.                                                                                | M   |                                                                  |
| ATT-12 | The scheduler marks `ABSENT` only when `now > shiftStart + graceMinutes + autoAbsentOffsetMinutes` **and** no session exists, no approved leave, no holiday, no weekly off.                                                             | M   | Explicitly satisfies the spec's "do not mark absent early" rule. |
| ATT-13 | Attendance records for a date are created lazily on first punch, or pre-materialised by the scheduler for the day (status `NOT_STARTED` until decided).                                                                                 | M   | Never store a placeholder `ABSENT`.                              |
| ATT-14 | Raw punches are append-only in `attendancepunches`; the derived `attendances` doc may be recomputed but the raw table is never mutated or deleted.                                                                                      | M   | No update/delete path exists for punches.                        |
| ATT-15 | Admin/Manager can view attendance by date range × department × employee × status × shift, paginated.                                                                                                                                    | M   | Managers are auto-scoped to their department.                    |
| ATT-16 | Attendance MVP view for a single day returns roster-joined rows including employees with no record (rendered `ABSENT`/`OFF`/`HOLIDAY`/`LEAVE` as appropriate).                                                                          | M   | No phantom "missing row" ambiguity in the UI.                    |
| ATT-17 | Employee can submit an **attendance correction request** for [in, out, both, missing-punch-out] with reason. Original values are copied into the request.                                                                               | M   | Status changes to `PENDING_CORRECTION` for the affected date.    |
| ATT-18 | Only the employee's reporting manager or an Admin may approve/reject a correction. Manager self-requests escalate to Admin.                                                                                                             | M   | `403` otherwise; self-approval blocked.                          |
| ATT-19 | Approving a correction appends an audited `CORRECTION_APPLIED` punch adjustment, recomputes the attendance record, and stores `originalValues` for traceability.                                                                        | M   | Audit log contains before/after and approver.                    |
| ATT-20 | Employee MUST NOT be able to modify attendance, shift, or status by any API other than the correction request flow.                                                                                                                     | M   | Route table proves it; tested.                                   |
| ATT-21 | Monthly attendance summary per employee (present/absent/late/half/leave/OT totals) for reports.                                                                                                                                         | M   | Aggregation pipeline with index support.                         |

### 2.7 Leave management (`LV`)

| ID    | Requirement                                                                                                                                                                                | Pri | Acceptance criteria                                                                              |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | ------------------------------------------------------------------------------------------------ |
| LV-01 | Seed leave types: `Casual (CL)`, `Sick (SL)`, `Earned (EL)`, `Emergency (EMERGENCY)`, `Unpaid (LWP)`.                                                                                      | M   | With default annual allocations (e.g. 12/10/15/5/0) and `isPaid` flags.                          |
| LV-02 | Admin can add/edit/deactivate leave types and set allocation, carry-forward cap, max days per request, document requirement, and whether holidays/weekly offs are excluded from the count. | M   | Changing allocation affects **future** balance recalculation only; historical records untouched. |
| LV-03 | Employee submits a leave application with type, from/to date, computed total days, reason, optional document.                                                                              | M   | Server recomputes `totalDays`; client value ignored.                                             |
| LV-04 | Overlapping applications (any non-`CANCELLED`, non-`REJECTED*` status) for the same employee MUST be rejected.                                                                             | M   | `409 OVERLAPPING_LEAVE`.                                                                         |
| LV-05 | Submission MUST validate available balance where the type is paid; `available = allocated + carryForward − used − pending`.                                                                | M   | Insufficient → `422 INSUFFICIENT_BALANCE` with the numbers.                                      |
| LV-06 | On submission, requested days are reserved as `pending` and the workflow's first step becomes active.                                                                                      | M   | Balance doc updates atomically.                                                                  |
| LV-07 | Step 1: reporting manager approves or rejects with an optional comment.                                                                                                                    | M   | Notifications to employee; on approve, step 2 activates.                                         |
| LV-08 | Step 2: Admin/HR gives final approval or rejection.                                                                                                                                        | M   | Only after step 1 approval.                                                                      |
| LV-09 | Leave is **not** considered approved until all steps are approved. Balance is deducted from `pending` to `used` only at final approval.                                                    | M   | `used` unchanged while pending.                                                                  |
| LV-10 | Statuses are exactly: `PENDING_MANAGER`, `REJECTED_MANAGER`, `PENDING_ADMIN`, `APPROVED`, `REJECTED_ADMIN`, `CANCELLED`.                                                                   | M   | Enum enforced in schema + response.                                                              |
| LV-11 | Employee can cancel while `PENDING_MANAGER` or `PENDING_ADMIN`; cancellation releases reserved balance and closes the workflow step.                                                       | M   | Post-final-approval cancellation requires Admin and reverses `used` (audited).                   |
| LV-12 | A complete approval history MUST be kept: step, decision, actor, role, timestamp, comment.                                                                                                 | M   | `approvalSteps[]` immutable append.                                                              |
| LV-13 | Approved leave MUST be reflected in attendance as `LEAVE` for every work date in range, and MUST prevent shift assignment on those dates.                                                  | M   | Backfill runs inside the approval transaction/step.                                              |
| LV-14 | Department leave calendar shows approved + pending leaves per date, with a staffing-shortage highlight when `onLeave + onShift − minStaffing < 0` for a shift.                             | M   |                                                                                                  |
| LV-15 | Manager may only act on applications of their reporting employees; Admin sees all.                                                                                                         | M   | Scope test enforced.                                                                             |
| LV-16 | Employees cannot approve their own applications; if the requester is a manager, step 1 routes to Admin.                                                                                    | M   | Workflow seeding rule.                                                                           |
| LV-17 | Leave request documents are validated (MIME whitelist, ≤5 MB) and served through an authorised endpoint, never a public folder.                                                            | M   | Direct file URL without auth → `401`.                                                            |
| LV-18 | Admin can adjust an employee's balance (grant, correction, carry-forward) with a mandatory reason; audited.                                                                                | M   | Balance ledger entry created.                                                                    |

### 2.8 Notifications (`NTF`)

| ID     | Requirement                                                                                                                                                                                                                                                                                         | Pri | Acceptance criteria                                                   |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | --------------------------------------------------------------------- |
| NTF-01 | A persisted in-app notification MUST be created for every event in the catalogue: roster published, shift assigned, shift changed, leave submitted, manager decision, admin decision, correction decision, missing punch-out reminder, leave cancellation, balance adjustment, account deactivated. | M   | One row per recipient per event; idempotency key prevents duplicates. |
| NTF-02 | Notifications are pushed in real-time to `user:{id}` rooms. Admin gets operational events in `role:ADMIN`.                                                                                                                                                                                          | M   | Reconnect → client refetches unread.                                  |
| NTF-03 | Notification list supports unread filter, pagination, mark-one-read, mark-all-read.                                                                                                                                                                                                                 | M   | Unread count endpoint for the bell badge.                             |
| NTF-04 | Email delivery is optional per event class and routed through the channel adapter. Failures are logged and never fail the originating business operation.                                                                                                                                           | M   | Email failure does not roll back a leave approval.                    |
| NTF-05 | Missing punch-out reminder is emitted by a cron job to employees with an open session past `shiftEnd + reminderOffsetMinutes` (default 30).                                                                                                                                                         | M   | At most one reminder per session (`reminderSentAt`).                  |

### 2.9 Dashboards (`DSH`)

| ID     | Requirement                                                                                                                                                                                                                                                                 | Pri | Acceptance criteria                                                                    |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | -------------------------------------------------------------------------------------- |
| DSH-01 | **Admin dashboard**: total employees, active employees, present today, absent today, on leave today, per-shift headcount (A/B/C), pending leave approvals, upcoming shift changes, department-wise distribution.                                                            | M   | Single aggregated endpoint `GET /dashboard/admin` returns all cards in one round trip. |
| DSH-02 | Admin dashboard charts: 14-day attendance trend, department distribution, shift-wise staffing, weekly roster overview, pending approvals table, recent activity feed (from `auditlogs`).                                                                                    | M   | Charts render from one payload; no N+1 client calls.                                   |
| DSH-03 | **Manager dashboard**: team size, present/absent/on-leave today, pending leave requests, weekly team roster, late arrivals, correction requests, department staffing overview, with date + employee filters.                                                                | M   | Auto-scoped to the manager's department(s).                                            |
| DSH-04 | **Employee dashboard**: welcome header (name, code), department, reporting manager, today's shift, today's attendance status, punch buttons with live elapsed timer, weekly shift calendar, leave balances, pending applications, recent attendance history, notifications. | M   | Punch buttons reflect state machine (IN available / OUT available / done).             |
| DSH-05 | Dashboards MUST be responsive: cards stack, tables become horizontally scrollable or card lists < 768 px.                                                                                                                                                                   | M   | Verified at 360 px / 768 px / 1440 px.                                                 |

### 2.10 Reports & analytics (`RPT`)

| ID     | Requirement                                                                                                                                                                         | Pri | Acceptance criteria                                                |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------------------ |
| RPT-01 | Reports: daily, weekly, monthly attendance; department-wise; employee-wise; shift-wise staffing; late arrivals; overtime; leave utilization; leave approval history; weekly roster. | M   | Each has a documented query contract in `08-api-specification.md`. |
| RPT-02 | Every report supports date range, department, employee, and status filters where meaningful, plus pagination.                                                                       | M   |                                                                    |
| RPT-03 | Every report is exportable as **CSV** and **XLSX**.                                                                                                                                 | M   | XLSX via `exceljs` streaming writer; CSV streamed.                 |
| RPT-04 | Exports honour the same authorization scope as the on-screen report (a manager's export cannot contain other departments).                                                          | M   | Verified by test.                                                  |
| RPT-05 | Export row cap (default 50 000) returns `413 EXPORT_TOO_LARGE` with guidance to narrow the range.                                                                                   | M   |                                                                    |

### 2.11 Audit (`AUD`)

| ID     | Requirement                                                                                                                                                                                                      | Pri | Acceptance criteria                                     |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------- |
| AUD-01 | Audit log records: actor (user+role), action code, entity type, entity id, before/after diff (redacted), IP, user agent, request id, timestamp.                                                                  | M   | Immutable collection; no update/delete endpoints.       |
| AUD-02 | Audited actions include all credential events, employee/department/shift/leave-type CRUD, roster create/update/publish, attendance correction decisions, leave decisions, balance adjustments, settings changes. | M   | Enumerated action catalogue in `04-database-design.md`. |
| AUD-03 | Admin can query audit logs by actor, entity, action, date range with pagination; Manager can read only entries for their department's attendance/leave entities.                                                 | M   |                                                         |

### 2.12 System settings & jobs (`SYS`)

| ID     | Requirement                                                                                                                                                                                                                                                            | Pri | Acceptance criteria                                                           |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ----------------------------------------------------------------------------- |
| SYS-01 | Admin-editable `orgsettings`: timezone, week start, default weekly offs, minRestHours, punch windows, half-day threshold, auto-absent offset, reminder offsets, export cap, roster retention.                                                                          | M   | Singleton doc, validated, audited; values cached in memory with invalidation. |
| SYS-02 | Cron jobs run idempotently and are guarded by `joblocks` so a second instance does not double-process.                                                                                                                                                                 | M   | Lock document with `lockedUntil`.                                             |
| SYS-03 | Jobs: `attendance:materialize` (00:30 daily), `attendance:autoAbsent` (every 15 min), `attendance:closeStaleSessions` (hourly), `notify:missingPunchOut` (every 30 min), `leave:carryForward` (Jan 1), `token:purgeExpired` (daily 02:00), `roster:archive` (monthly). | M   | Job runbook + last-run status surfaced to Admin.                              |
| SYS-04 | Health endpoint `GET /health` reports app, DB, and scheduler status.                                                                                                                                                                                                   | M   |                                                                               |

---

## 3. Non-functional requirements

### 3.1 Performance

- **NFR-P1** p95 API latency ≤ **300 ms** for list/detail endpoints at 10 000 employees, 300 000 attendance rows (index-backed queries only; no unindexed `$regex` on large collections).
- **NFR-P2** Dashboard aggregation endpoint p95 ≤ **800 ms** using pre-aggregated counters and date-bounded indexes.
- **NFR-P3** Roster matrix for 200 employees × 7 days renders data in ≤ **500 ms** (single query, single assembler).
- **NFR-P4** Exports stream with constant memory (< 100 MB RSS growth) regardless of row count.
- **NFR-P5** Initial JS bundle ≤ 350 KB gzip; charts and export modules lazy-loaded.
- **NFR-P6** All list APIs paginated; hard cap 100 per page.

### 3.2 Scalability

- **NFR-S1** Stateless API nodes (JWT, no in-process session) — horizontally scalable behind a load balancer; Socket.IO uses a Redis adapter when `REDIS_URL` is set.
- **NFR-S2** All recurring work is in guarded cron jobs, safe under N instances.
- **NFR-S3** Schema supports adding a third+ approval step and additional departments/leave types without migration.

### 3.3 Security

- **NFR-SEC1** Passwords: bcrypt cost 12, minimum 8 chars with a complexity check, never logged, never returned.
- **NFR-SEC2** RBAC + department scope enforced server-side on every route (see [02-roles-and-permissions.md](./02-roles-and-permissions.md)).
- **NFR-SEC3** Helmet secure headers, strict CORS allow-list from env, `express-rate-limit` on `/auth/*` (20/15 min) and globally (300/min/IP), request body size limits (100 KB JSON, 6 MB multipart).
- **NFR-SEC4** Input validation with Zod on **every** body/query/param; unknown keys stripped; Mongo operator injection blocked (`sanitize` on `$`/`.` keys, `strictQuery`).
- **NFR-SEC5** IDOR-proof: all resource reads derive their filter from the actor's scope; `403` (not `404` masking required) with generic message.
- **NFR-SEC6** File uploads: MIME + magic-byte check, random UUID filename, stored outside the static web root, served only via authorised controller with `Content-Disposition`.
- **NFR-SEC7** No secret in the repo; all config via env with a validated schema that fails fast at boot.
- **NFR-SEC8** Audit logs are append-only; no API path mutates them.

### 3.4 Reliability & data integrity

- **NFR-R1** Multi-document writes critical to correctness (employee creation, leave final approval + balance + attendance backfill, correction approval) run inside MongoDB transactions.
- **NFR-R2** Every unique/compound index from [04-database-design.md](./04-database-design.md#23-index-catalogue-spec-13-compliance-matrix) exists; duplicate-key errors are mapped to `409` with a domain-specific code.
- **NFR-R3** Attendance recomputation is idempotent and replayable from raw punches.
- **NFR-R4** Backup: daily `mongodump`, 30-day retention; restore procedure documented in the deployment runbook (Phase 11).

### 3.5 Usability & UI/UX

- **NFR-U1** Consistent design tokens: 8 px spacing scale, 4 elevation levels, semantic colour roles (primary/success/warning/danger/neutral), 5 typographic sizes.
- **NFR-U2** Every async view has **loading skeleton**, **empty state**, and **error state** with retry.
- **NFR-U3** Destructive actions require a confirmation dialog naming the entity; all mutations produce a toast.
- **NFR-U4** Keyboard accessible: focus states visible, dialogs trap focus, tables navigable; colour is never the only status signal (badges carry text).
- **NFR-U5** Responsive at 360 / 768 / 1024 / 1440 px; no horizontal page scroll except inside designated table containers.
- **NFR-U6** Status badges use a single shared vocabulary and colour mapping across all roles.

### 3.6 Maintainability & quality

- **NFR-M1** Backend: services are pure of HTTP concerns; no business logic in controllers; no `mongoose` calls in React.
- **NFR-M2** Central error taxonomy (`AppError` subclasses) with a single Express error handler producing `{ success, error: { code, message, details } }`.
- **NFR-M3** Test coverage gate: ≥ 80 % statements on `server/src/services`.
- **NFR-M4** ESLint + Prettier enforced; conventional commit messages.
- **NFR-M5** Structured JSON logging (pino) with request id correlation; no `console.log`.

### 3.7 Time, locale & timezone

- **NFR-T1** All persistence in UTC; conversion only at the boundary via a single `time` utility module.
- **NFR-T2** `workDate` is a `YYYY-MM-DD` string in `ORG_TIMEZONE`; night-shift work date = shift start date.
- **NFR-T3** No business computation uses the client clock. Server clock is authoritative (spec §6).
- **NFR-T4** Display uses `Intl.DateTimeFormat` with the org timezone and 12-hour format with AM/PM (matching the spec's shift labels).

### 3.8 Observability & operations

- **NFR-O1** `/health` and `/health/ready` endpoints.
- **NFR-O2** Cron job status (`lastRunAt`, `lastDurationMs`, `lastStatus`, `lastError`) persisted and exposed to Admin.
- **NFR-O3** Failed login, authorization denials, and token-reuse events are logged at `warn` with actor + IP.

---

## 4. Constraints & assumptions

1. **Single organization, single timezone.** Multi-tenant support is schema-reserved (`orgId`) but not implemented.
2. **One management level** — Manager → Employee. The approval engine supports N steps but v1 seeds 2.
3. **MongoDB is reachable at boot**; the app fails fast otherwise. Transactions require a replica set (documented; local dev uses `--replSet` or Atlas).
4. **Email is optional** in v1; the console channel is the default in development.
5. **The roster is the authoritative source** of an employee's shift for a work date; the employee's `defaultShiftId` is only a fallback.
6. **Historical immutability**: published roster versions, raw punches, audit logs, and approval steps are never rewritten.
7. **No payroll** — overtime/leave data is exported, not computed into money.

## 5. Acceptance of the whole system

The system is accepted when a reviewer, using only the UI, can:

1. Log in as each of the three roles and see role-appropriate navigation.
2. Create a department, an employee, and assign a reporting manager.
3. Configure a shift and generate + publish a weekly roster, with conflicts blocked and employees notified.
4. Punch in/out, see late/half-day/overtime classification correct across a **night shift**, request a correction, and have it approved with an audit entry.
5. Submit a 3-day leave, have the manager approve, the admin finalise, and see the balance deducted once and attendance show `LEAVE`.
6. Export a monthly attendance report to CSV and XLSX with only in-scope rows.
7. Attempt cross-department access as a manager and cross-role access as an employee, and be denied.
