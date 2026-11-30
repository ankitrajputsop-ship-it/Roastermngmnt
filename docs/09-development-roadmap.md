# 09 — Development Roadmap

**Spec reference:** §16 Development Approach — 11 phases, and for **every** phase: explain business logic,
schema, API design, implement backend, test APIs, implement frontend, test the workflow, explain
integration. _"Do not proceed to the next phase until the current phase is implemented and tested."_

This roadmap is that contract, made executable. Each phase lists **scope**, **deliverables**,
**test gate** and a binary **exit criterion**. A phase is not "done" until its exit criterion passes
(see also [README §6 Definition of Done](./README.md#6-definition-of-done-applies-to-every-phase)).

---

## Phase overview

```mermaid
flowchart LR
    P1[1 · SRS<br/>DONE] --> P2[2 · Architecture<br/>DONE]
    P2 --> P3[3 · Auth & RBAC]
    P3 --> P4[4 · Dept & Employee]
    P4 --> P5[5 · Shifts]
    P5 --> P6[6 · Weekly Roster]
    P6 --> P7[7 · Attendance]
    P7 --> P8[8 · Leave]
    P8 --> P9[9 · Notifications]
    P9 --> P10[10 · Reports & Dashboards]
    P10 --> P11[11 · Security, Test, Deploy]
```

| Phase | Name                                    | Depends on | Relative size                                               |
| ----- | --------------------------------------- | ---------- | ----------------------------------------------------------- |
| 1     | Requirement analysis & functional spec  | —          | ✅ **complete** (`01-srs.md`, `10-edge-cases-and-rules.md`) |
| 2     | Architecture, HLD, LLD, ER              | 1          | ✅ **complete** (`03`–`07`)                                 |
| 3     | Roles, permissions, authentication      | 2          | M                                                           |
| 4     | Departments & employees                 | 3          | M                                                           |
| 5     | Shift management                        | 4          | S                                                           |
| 6     | Weekly roster                           | 5          | **XL**                                                      |
| 7     | Attendance & punch in/out               | 6          | **XL**                                                      |
| 8     | Leave & multi-level approval            | 7          | **L**                                                       |
| 9     | Notifications                           | 8          | S                                                           |
| 10    | Reports, exports, dashboards            | 9          | L                                                           |
| 11    | Security hardening, testing, deployment | 10         | M                                                           |

---

## Phase 1 — Requirement analysis & functional specification ✅

**Business logic** — capture every actor, capability, rule and prohibition from the 17-section spec, and
resolve the gaps the spec leaves open before they become accidental behaviour.

**Deliverables**

- [x] `01-srs.md` — 96 numbered functional requirements, 20 non-functional requirement groups, 7-test acceptance suite.
- [x] `10-edge-cases-and-rules.md` — 41 missing business rules resolved, 60 edge cases, 20 absolute-rule compliance checklist.

**Test gate** — none (documentation), but the requirement IDs are the backbone of all later test names.

**Exit criterion** — every sentence in the spec maps to at least one `FR-*` id, and every "must not" maps
to a `D#` row in the compliance checklist.

---

## Phase 2 — System architecture, HLD, LLD, ER ✅

**Deliverables**

- [x] `03-workflows.md` — 10 workflow/sequence/state diagrams.
- [x] `04-database-design.md` — 20 collections, ER diagram, index catalogue, duplicate-prevention matrix.
- [x] `05-hld-architecture.md` — context, layers, realtime, scheduler, security, errors, config, deployment.
- [x] `06-lld-modules.md` — service contracts, `time.js` kernel, status-derivation truth table, algorithms.
- [x] `07-folder-structure.md` — full `server/` and `client/` trees.
- [x] `08-api-specification.md` — 109 REST endpoints + 7 socket events.

**Exit criterion** — an implementer can build any module from these documents without making an
architecture decision. _(This is the gate the current deliverable is submitted against.)_

---

## Phase 3 — Roles, permissions & authentication

**Business logic** — identity, credential lifecycle, token rotation with reuse detection, role
assignment, department scope resolution, and the three-layer authorization model (ADR-11). This phase
creates the **security backbone** every later phase plugs into, so it is built first and cannot be
retrofitted.

**Schema** — `users`, `refreshtokens`, `orgsettings` (minimal), `counters`, `auditlogs` (needed from day
one), `jobs` (needed by the token purge job).

**API** — §1 of `08-api-specification.md` (6 endpoints) + `GET /health`.

**Backend deliverables**

1. `config/env.js` (Zod, fail-fast), `config/db.js`, `config/logger.js`, `config/constants.js`, `config/permissions.js`.
2. `utils/errors.js`, `utils/asyncHandler.js`, `utils/time.js` (**with full unit tests first**), `utils/redact.js`.
3. `middleware/`: `requestId`, `authenticate`, `requirePermission`, `validate`, `rateLimit`, `errorHandler`, `notFound`.
4. `services/token.service.js`, `services/auth.service.js`, `services/audit.service.js`, `services/guards.js`.
5. `models/user.model.js`, `refreshToken.model.js`, `auditLog.model.js`, `counter.model.js`, `job.model.js`, `orgSettings.model.js`.
6. `seeds/01.settings.seed.js`, `06.admin.seed.js` (bootstrap admin from env).
7. `jobs/token.purgeExpired.job.js` + `withJobLock.js` + `scheduler.js` skeleton.
8. `app.js` + `server.js` (graceful shutdown, socket bootstrap placeholder).

**Frontend deliverables**

1. `api/client.js` (axios + single-flight refresh queue), `context/AuthContext.jsx`.
2. `routes/RequireAuth.jsx`, `routes/paths.js`, `App.jsx` router skeleton.
3. `pages/auth/LoginPage.jsx`, `ChangePasswordPage.jsx`, `layouts/AuthLayout.jsx`.
4. `components/ui/`: `Button`, `Input`, `Checkbox`, `Alert`, `Spinner`, `Toast`, `ToastContext` (minimum viable set).
5. `layouts/{Admin,Manager,Employee}Layout.jsx` shells with `Sidebar` built from permissions.

**Test gate**

- `time.test.js` — DST, Monday-of, `localDateTime`, `workDate` for a night shift. **100 % coverage required.**
- `auth.test.js` — login ok/ko, lockout after 5, refresh rotation, reuse detection revokes family, logout, deactivated user blocked.
- `rbac.test.js` — every T1–T14 case from `02-roles-and-permissions.md` §8 that applies at this stage.

**Exit criterion**

> A user of each role can log in, see role-appropriate navigation, be denied a route they should not
> have, have their access token silently refreshed, and be forcibly logged out when an Admin deactivates
> them. Replaying an old refresh cookie logs out the whole family.

---

## Phase 4 — Department & employee management

**Business logic** — the org chart. Every downstream module resolves a department and a reporting manager,
so this phase establishes the data that scope resolution depends on (and the cycle/role validation that
keeps approvals from dead-ending — MR-07).

**Schema** — `departments`, `employees` (+ the 5 seeded departments).

**API** — §2 (7 endpoints) and §3 (10 endpoints) of `08-api-specification.md`.

**Backend deliverables**

1. `department.service.js`, `employee.service.js` with the transactional create from `06-lld §4.1`.
2. Reporting-cycle detection (`assertNoReportingCycle`), role validation, `employeeCode` counter.
3. Scope helper used by every list query (`scopeOf(actor)`).
4. `leavetypes` + `leavebalances` seeding on employee creation (needed in Phase 8 — stub the model now).
5. Seeds `02.departments`, `04.leaveTypes`, `07.demoEmployees` (dev only).

**Frontend deliverables**

1. `pages/admin/DepartmentsPage.jsx` + `DepartmentForm`.
2. `pages/admin/EmployeesPage.jsx`, `EmployeeDetailPage.jsx`, `EmployeeForm` (dept + manager selects).
3. `components/ui/Table` with sorting/pagination/empty state; `ConfirmDialog`.
4. `pages/manager/TeamPage.jsx` (read-only, scope-driven).

**Test gate**

- `department.test.js` — CRUD, duplicate code, deactivate blocked while employees exist.
- `employee.test.js` — transactional create (verify user + balances created), duplicate email, circular reporting, role validation, deactivation revokes tokens, self-update whitelist.
- `rbac.test.js` — Manager sees only own department; Employee cannot list employees.

**Exit criterion**

> Admin can create a department and an employee with a manager, the employee can log in with the issued
> temporary password and change it, and a Manager sees exactly their team and nothing else.

---

## Phase 5 — Shift management

**Business logic** — shift _templates_ only (no assignments yet). The critical work is the **time kernel
integration**: cross-midnight derivation, gross/paid minutes, grace, staffing bounds. Getting
`resolveShiftInstance` right here prevents the entire class of night-shift bugs in Phases 6–7.

**Schema** — `shifts` (+ 3 seeded shifts A/B/C).

**API** — §4 (6 endpoints).

**Backend deliverables**

1. `shift.service.js` with derived `crossesMidnight`, `grossMinutes`, `paidMinutes` (never stored from client).
2. Validation rules: `endTime !== startTime`, `minStaffing ≤ maxStaffing`, `maxStaffing = 0` = unlimited.
3. `shift-in-use` guard (SFT-06).
4. `resolveShiftInstance` wired into `time.js` with dedicated tests.

**Frontend deliverables**

1. `pages/admin/ShiftsPage.jsx`, `ShiftForm`, `ShiftChipPreview` (live preview incl. "next day" badge).
2. `utils/formatDuration.js`.

**Test gate**

- `shift.test.js` — CRUD, cross-midnight derivation, min/max validation, deactivate-in-use → 409.
- `time.test.js` — `resolveShiftInstance` for A, B, C across a DST-free and a hypothetical DST zone.

**Exit criterion**

> Admin can configure Shift C as 22:00–06:00, the UI shows it crossing midnight with 8 h gross / 7 h
> paid, and the API rejects an impossible shift (equal start/end) and a deactivation of a shift in use.

---

## Phase 6 — Weekly roster management (**highest-risk phase**)

**Business logic** — the planning heart of the product. A roster turns shift templates into a
per-employee, per-day plan, and is the **authority** for what attendance expects. Therefore: a draft vs
published distinction, exhaustive validation (overlap, rest, leave), staffing warnings, version history,
and notification on publish. The generator must be **deterministic** so admins trust it.

**Schema** — `rosters`, `rosterentries`, `rosterversions`, `holidays` (needed for validation).

**API** — §5 (15 endpoints) and §10 (4 holiday endpoints).

**Backend deliverables**

1. `roster.service.js`: create header (Monday validation), `setCell`, `bulk`, `copyPreviousWeek`, `reopen`.
2. `roster.validator.js`: the **single** rule table used by generate/cell/validate/publish
   (`03-workflows §3.2`) — overlap, insufficient rest, employee on leave, inactive employee/shift, under/over staffing, holiday over-assignment, unassigned employee.
3. `roster.generator.js`: deterministic balanced allocation (`06-lld §8.4`), always `DRAFT`.
4. `publish` with transaction + `rosterversions` snapshot + checksum + diff.
5. Optimistic concurrency (`version`) → `409 STALE_ROSTER`.
6. `holiday.service.js` + seeds.

**Frontend deliverables**

1. `pages/admin/RosterPage.jsx` with `RosterToolbar` (department, week navigator, filters),
   `RosterGrid` (sticky first column, 7 day columns), `RosterCell`, `ShiftChip`, `ShiftPalette`.
2. Drag-and-drop (HTML5 DnD) → optimistic update → revert + toast on `409`.
3. `RosterValidationPanel` — errors blocking, warnings amber, click-to-navigate to the cell.
4. `RosterVersionDrawer` — version history with diff counts.
5. `pages/employee/MyRosterPage.jsx` (read-only weekly calendar).
6. `pages/manager/TeamRosterPage.jsx` (read-only).

**Test gate**

- `roster.validator.test.js` — every rule code, including C(Mon)+A(Tue) rest violation and leave conflict.
- `roster.generator.test.js` — **determinism** (same input → identical output), respects weekly offs/leaves/holidays, warnings when unfillable.
- `roster.test.js` — cell update, bulk, copy, publish blocked on error, publish allowed on warning only, version snapshot + diff, stale version → 409, no auto-publish.
- `notification` stub assertions — pending final wiring in Phase 9.

**Exit criterion**

> Admin can generate a week for IT, see the conflict markers, fix them, publish, and see a new version in
> history; publishing with an overlap is refused; publishing with only under-staffing succeeds and says so.
> The employee sees the same week in their own calendar.

---

## Phase 7 — Attendance & punch in/out (**highest-value phase**)

**Business logic** — server-authoritative time capture, session integrity, and the derived daily record.
This phase must be built **on top of** `deriveStatus` from `06-lld §6` — not with ad-hoc conditionals in
controllers. Two-tier storage (raw punches + derived record) makes corrections, leave backfill and
recompute all safe.

**Schema** — `attendances`, `attendancepunches`, `attendancecorrections`.

**API** — §6 (10 endpoints), §7 (5 correction endpoints).

**Backend deliverables**

1. `attendance.calculator.js`: `deriveStatus` + `recompute` (pure, table-tested), `buildCtx`.
2. `attendance.service.js`: `punchIn`, `punchOut`, window guards, duplicate guards, auto-close path.
3. `correction.service.js`: submit/decide with transaction + correction punches + `originalValues`.
4. `attendance.backfill.js` (used by leave later) — leave-safe upsert.
5. Jobs: `materialize`, `autoAbsent`, `closeStaleSessions` + tests.
6. `/attendance/day` gap-filling assembler (roster-driven rows).
7. Settlement of overtime approval + lock endpoints.

**Frontend deliverables**

1. `EmployeeDashboardPage` `PunchCard` — state machine (can punch in / can punch out / done), live
   elapsed timer, disabled reason tooltips (`OUTSIDE_PUNCH_WINDOW` shows the allowed range).
2. `MyAttendancePage` — history table + month summary cards.
3. `CorrectionRequestModal` (with original-value display).
4. `pages/admin/AttendancePage.jsx` — day sheet + date range + filters + export buttons (export wiring in Phase 10).
5. `pages/manager/TeamAttendancePage.jsx`, `TeamCorrectionsPage.jsx` (approve/reject with comment).
6. `AttendanceStatusBadge` + `statusMeta` colour map (single vocabulary).

**Test gate**

- `attendance.calculator.test.js` — all 12 truth-table rows; half-day thresholds; rules 1/5/6 from
  `06-lld §14` (night punch-out attribution, no early absent).
- `attendance.test.js` — duplicate in, out without in, window edges, auto-close > 16 h, multiple sessions.
- `correction.test.js` — duplicate request, employee cannot decide, manager cannot self-approve, original values preserved, recompute after approval.
- `autoAbsent.test.js` — does **not** fire before `start + grace + offset`; fires after; skips leave/holiday/off.

**Exit criterion**

> A night-shift employee punches in at 22:03 and out at 06:12; the record belongs to the previous work
> date with 9 h worked and 0 late minutes; auto-absent never marks them absent during the shift; a
> correction fixes a missing punch-out with a visible before/after and an audit entry.

---

## Phase 8 — Leave management & multi-level approval

**Business logic** — the day-counting engine, the reservation model (`pending` → `used`, ADR-10), the
N-step approval state machine (`approvalSteps[]`, ADR-09), and the **side effects** on attendance and
rosters. The single most important property: _nothing is approved until both steps pass, and balance
moves exactly once._

**Schema** — `leavetypes` (already seeded), `leavebalances`, `leaveapplications`.

**API** — §8 (12 endpoints) and §9 (5 leave-type endpoints).

**Backend deliverables**

1. `leave.calculator.js`: `computeLeaveDays` (holidays/weekly offs/roster offs), balance availability math.
2. `leave.service.js`: `apply` (overlap, balance, document, max-days, escalation), `managerDecision`,
   `finalDecision`, `cancel`, `previewDays`.
3. Balance lifecycle: reserve on submit, release on reject/cancel, commit on final approve — all transactional.
4. `backfillAttendance` + `raiseRosterConflicts` (idempotent, locked-period aware).
5. Approval-step resolution: reporting manager → Admin fallback (MR-07), no self-approval (MR-08),
   reassignment on manager deactivation (EC-14).
6. `balance.adjust` endpoint (audited, reason required).
7. `leave:yearRollover` job.

**Frontend deliverables**

1. `EmployeeDashboardPage` — `LeaveBalanceCards`, pending applications.
2. `MyLeavePage` — `LeaveTable`, `LeaveApplyModal` with **live `previewDays`** call (shows excluded dates
   before submit), document upload.
3. `ApprovalTimeline` — visual 2-step state (assigned / approved / rejected, with comments).
4. `pages/manager/TeamLeaveApprovalsPage.jsx` — queue with `waitingSince`, `LeaveApprovalDrawer`.
5. `TeamLeaveCalendarPage` — month grid with per-day chips, shortage highlights, privacy-respecting
   (type + day only, no reason — MR-41).
6. `pages/admin/LeaveApplicationsPage.jsx` (final approval), `LeaveTypesPage`, `LeaveBalancesPage` (adjust dialog).

**Test gate**

- `leave.calculator.test.js` — weekend-spanning (EC-21), all-weekend (EC-22), holiday-in-range (EC-23), month boundary (EC-25), half day.
- `leave.test.js` — overlap blocked, insufficient balance blocked, reserve on submit, `used` unchanged after step 1, `pending → used` exactly once at step 2, rejection releases, cancel releases, self-approval blocked, escalation when no manager, admin final only.
- Integration with attendance: approved leave yields `LEAVE` rows; roster conflict flagged (MR-25).
- `rbac.test.js` — Manager cannot approve another department's leave (T7), cannot approve own (T8).

**Exit criterion**

> An employee applies for 3 days spanning a weekend (2 days computed), the manager approves, the admin
> finalises, the balance is deducted once for 2 days, those days read `LEAVE` in attendance, the
> department calendar shows the person with a staffing shortage, and the whole path is in the audit log.

---

## Phase 9 — Notifications

**Business logic** — a single fan-out path (domain event → persisted notification → socket + optional
email). Persist-before-emit is non-negotiable (ADR-12), because a dropped socket frame must never lose a
business notification.

**Schema** — `notifications`.

**API** — §11 (4 endpoints) + socket contract §17.

**Backend deliverables**

1. `events/emitter.js` + `notification.listener.js` with the recipient-resolution table
   (`03-workflows §8`).
2. `notification.service.js`: persist with `idempotencyKey`, emit, unread count.
3. `channels/` — `console` + `smtp` + event allow-list from settings (ADR-16).
4. Socket.IO auth handshake + room joins + emit helpers; Redis adapter when `REDIS_URL` set.
5. `notify.missingPunchOut.job.js` + `AUTO_SESSION_CLOSED` emitters.
6. Wire Phase 6 and Phase 8 emissions (currently stubs).

**Frontend deliverables**

1. `SocketContext` (connect with token, reconnect, `session:revoked` → logout).
2. `NotificationContext` + `NotificationBell` with unread badge + `NotificationPanel` (mark read / all read).
3. `MyNotificationsPage`.
4. Toast bridge for high-priority types.
5. Refetch-on-reconnect for unread counts.

**Test gate**

- `notification.test.js` — one row per recipient per event; idempotency prevents duplicates on double
  publish; email channel selected by settings; channel failure does not fail the business operation;
  `MISSING_PUNCH_OUT` sent at most once per session.
- Socket smoke test — a connected client receives `notification:new` after a leave decision.

**Exit criterion**

> Publishing a roster produces exactly one notification per affected employee, delivered live to a
> connected browser and present after a reload; a changed shift in a new version notifies only the
> changed employees.

---

## Phase 10 — Reports, analytics & dashboards

**Business logic** — read-only projections. The rule is that **every** report and export obeys the same
scope as the on-screen view (RPT-04). Dashboards are single-call read models, not client-side fan-out.

**Schema** — no new collections; aggregation over existing indexes.

**API** — §12 (11 reports), §13 (3 dashboards), §14 (2 audit), §15.3–15.5 (system).

**Backend deliverables**

1. `report.service.js` — 11 query contracts with cursor pagination.
2. `report.exporter.js` — streaming CSV + `exceljs` XLSX, row cap → `413`.
3. `dashboard.service.js` — `getAdminDashboard`, `getManagerDashboard`, `getEmployeeDashboard` using `Promise.all` aggregations.
4. `audit.service.query` with manager entity filtering (MR-38).
5. `recompute` repair tool endpoint with admin guard + audit.

**Frontend deliverables**

1. `ReportsPage` with tabbed report picker, `ReportFilters`, `ReportTable`, `ExportButtons` (blob download).
2. `charts/` — `AttendanceTrendChart`, `DepartmentDistributionChart`, `ShiftStaffingChart`, `LeaveUtilizationChart` (lazy-loaded `recharts`).
3. `AdminDashboardPage` — `StatCard` grid, charts, pending approvals table, recent activity feed.
4. `ManagerDashboardPage` — team cards, roster overview, late arrivals, corrections.
5. `AuditLogsPage` with before/after diff viewer.
6. `SettingsPage` — org settings form (timezone, rest hours, windows, thresholds, retention).

**Test gate**

- `report.test.js` — each report returns expected aggregates for a seeded fixture; manager export contains
  no foreign rows; export cap → 413; date filters respect `ORG_TIMEZONE`.
- `dashboard.test.js` — payload keys complete; manager dashboard scoped; employee dashboard reflects
  punch state.
- Performance check — admin dashboard p95 < 800 ms against a 300 000-row attendance fixture.

**Exit criterion**

> Admin opens the dashboard and every spec-required card and chart renders from one request; a manager
> exports a monthly attendance CSV containing only their department; `413` is returned for a request
> exceeding the row cap.

---

## Phase 11 — Security hardening, testing & deployment

**Business logic** — close the loop: prove the negative requirements, remove sharp edges, and make the
system runnable by someone other than its author.

**Deliverables**

1. **Full regression suite** green: unit + integration + the 7 acceptance scenarios in `01-srs §5`; the
   `D1–D20` compliance checklist executed as named tests.
2. **Authorization audit sweep** — every route in `08-api-specification.md` cross-checked against
   `02-roles-and-permissions.md`; a generated test matrix asserts each route rejects the roles that must not access it.
3. **E2E (Playwright)** — 3 role happy paths + 3 denial paths, run against a seeded database.
4. **Hardening pass** — `npm audit` clean, Helmet CSP verified in the browser, rate limits exercised,
   upload magic-byte validation tested with a disguised file, secrets checklist, `NODE_ENV=production` run.
5. **Performance pass** — `EXPLAIN` on every heavy query (indexes actually used), N+1 scan, bundle size check.
6. **Operational runbook** — `README.md` (prereqs, `.env`, `npm run seed`, run, test), MongoDB replica-set
   setup, **backup/restore procedure**, restore drill result, job monitoring, rollback steps.
7. **Seed & demo data** — one command produces a demo org (5 departments, ~25 employees, 3 shifts, leave
   types, holidays, 4 weeks of published rosters, attendance history) so the app is explorable immediately.

**Test gate** — the complete suite, plus a manual scripted walkthrough recorded in
`docs/phase-11-walkthrough.md`.

**Exit criterion (project acceptance)**

> A reviewer following only `README.md` can clone, configure, seed, start the app, and complete all seven
> acceptance scenarios in `01-srs §5` in under 15 minutes, with every negative-authorization test passing.

---

## Cross-phase engineering standards

These apply in **every** phase, not just at the end.

| Standard                                                                             | Applies from |
| ------------------------------------------------------------------------------------ | ------------ |
| `utils/time.js` is the only date logic                                               | Phase 3      |
| Every mutating service writes an audit entry                                         | Phase 3      |
| Every list endpoint is scoped by the actor's permissions                             | Phase 3      |
| Every route has `authenticate` unless explicitly public                              | Phase 3      |
| Zod validation on every body/query/param                                             | Phase 3      |
| Every new endpoint gets an integration test + one negative authorization test        | Phase 3      |
| Loading / empty / error states for every data screen                                 | Phase 3      |
| Responsive check at 360 / 768 / 1440 px                                              | Phase 4      |
| No `console.log`, no `any`-style loose validation, no client-trusted business values | Phase 3      |
| `npm run lint && npm test` must pass before a phase is declared complete             | Phase 3      |

---

## Suggested build order within a phase

1. **Models + indexes** (with index assertions in tests).
2. **Pure calculators** (`time`, `deriveStatus`, `computeLeaveDays`, `restHours`) — tests first.
3. **Services** with guard clauses — integration tests.
4. **Routes + validators + controllers** — Supertest.
5. **Seeds** so the frontend has data immediately.
6. **API modules + contexts/hooks** on the client.
7. **UI components** (reuse first, create only if missing).
8. **Pages**, then the responsive pass.
9. **Manual walkthrough**, then update the endpoint doc.

---

## Risk register

| Risk                                                  | Likelihood | Impact   | Mitigation                                                                                                          |
| ----------------------------------------------------- | ---------- | -------- | ------------------------------------------------------------------------------------------------------------------- |
| Night-shift / timezone bugs                           | High       | High     | Build and fully test `time.js` in Phase 3; truth-table tests in Phase 7; work date derived from shift start (MR-02) |
| Roster validation drift between generate/cell/publish | High       | High     | One `roster.validator.js` used by all three entry points (Phase 6)                                                  |
| Leave balance double-deduction                        | Medium     | High     | Reservation model + transactional `pending → used` + idempotent backfill (Phase 8)                                  |
| Authorization gap (IDOR)                              | Medium     | Critical | Three-layer enforcement + generated route × role test matrix in Phase 11                                            |
| Scope creep into payroll                              | Medium     | Medium   | Explicit non-goals (C1) and "no salary model exists" guard                                                          |
| Dashboard performance at scale                        | Medium     | Medium   | Pre-aggregated read models + index review in Phase 10                                                               |
| Local dev without replica set breaks transactions     | Medium     | Medium   | Documented `--replSet` / Atlas requirement in `README.md` (Phase 11)                                                |
| Notification storm on large roster publish            | Low        | Medium   | Batch insert + idempotency keys + async emission                                                                    |
