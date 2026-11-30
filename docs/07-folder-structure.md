# 07 — Project & Folder Structure

**Spec reference:** §15 UI/UX (reusable component architecture, separate layouts per role), §16
Development Approach.

Monorepo root:

```
roastermngmt/
├── README.md                  # how to run (written in Phase 3)
├── package.json               # root scripts: dev, build, test, seed (concurrently)
├── .gitignore
├── .editorconfig
├── docs/                      # ← this documentation set
│   ├── README.md
│   ├── 01-srs.md
│   ├── 02-roles-and-permissions.md
│   ├── 03-workflows.md
│   ├── 04-database-design.md
│   ├── 05-hld-architecture.md
│   ├── 06-lld-modules.md
│   ├── 07-folder-structure.md
│   ├── 08-api-specification.md
│   ├── 09-development-roadmap.md
│   └── 10-edge-cases-and-rules.md
├── server/
└── client/
```

---

## 1. Backend — `server/`

```
server/
├── package.json
├── .env.example
├── eslint.config.js
├── jest.config.js
├── src/
│   ├── app.js                       # express app factory (no listen) — testable
│   ├── server.js                    # http server + socket.io + cron bootstrap + graceful shutdown
│   │
│   ├── config/
│   │   ├── env.js                   # zod-validated env, fails fast at boot
│   │   ├── db.js                    # mongoose connect, replica-set aware, retry, events
│   │   ├── constants.js             # enums mirroring the client (roles, statuses, codes)
│   │   ├── permissions.js           # permission codes + role→permission map (doc 02)
│   │   ├── logger.js                # pino instance
│   │   └── socket.js                # io instance, auth handshake, room joins, emit helpers
│   │
│   ├── middleware/
│   │   ├── authenticate.js          # JWT verify + tokenVersion + isActive → req.auth
│   │   ├── requirePermission.js     # requirePermission(code) / requireRole(...roles)
│   │   ├── validate.js              # validate(schema, source) using zod
│   │   ├── rateLimit.js             # loginLimiter, refreshLimiter, globalLimiter, writeLimiter
│   │   ├── requestId.js             # X-Request-Id propagation
│   │   ├── upload.js                # multer memory storage + magic-byte sniff
│   │   ├── notFound.js
│   │   └── errorHandler.js          # single error → HTTP envelope mapper
│   │
│   ├── routes/
│   │   ├── index.js                 # mounts /api/v1/*
│   │   ├── auth.routes.js
│   │   ├── department.routes.js
│   │   ├── employee.routes.js
│   │   ├── shift.routes.js
│   │   ├── roster.routes.js
│   │   ├── attendance.routes.js
│   │   ├── correction.routes.js
│   │   ├── leave.routes.js
│   │   ├── leaveType.routes.js
│   │   ├── holiday.routes.js
│   │   ├── notification.routes.js
│   │   ├── report.routes.js
│   │   ├── dashboard.routes.js
│   │   ├── audit.routes.js
│   │   ├── settings.routes.js
│   │   ├── upload.routes.js
│   │   └── health.routes.js
│   │
│   ├── controllers/                 # thin: parse → service → respond. NO business logic.
│   │   ├── auth.controller.js
│   │   ├── department.controller.js
│   │   ├── employee.controller.js
│   │   ├── shift.controller.js
│   │   ├── roster.controller.js
│   │   ├── attendance.controller.js
│   │   ├── correction.controller.js
│   │   ├── leave.controller.js
│   │   ├── leaveType.controller.js
│   │   ├── holiday.controller.js
│   │   ├── notification.controller.js
│   │   ├── report.controller.js
│   │   ├── dashboard.controller.js
│   │   ├── audit.controller.js
│   │   ├── settings.controller.js
│   │   └── upload.controller.js
│   │
│   ├── validators/                  # zod schemas, one file per resource
│   │   ├── common.schema.js         # objectId, pagination, dateString, dateRange
│   │   ├── auth.schema.js
│   │   ├── department.schema.js
│   │   ├── employee.schema.js
│   │   ├── shift.schema.js
│   │   ├── roster.schema.js
│   │   ├── attendance.schema.js
│   │   ├── correction.schema.js
│   │   ├── leave.schema.js
│   │   ├── holiday.schema.js
│   │   ├── report.schema.js
│   │   └── settings.schema.js
│   │
│   ├── services/                    # ALL business logic. No req/res.
│   │   ├── auth.service.js
│   │   ├── token.service.js         # issue/rotate/revoke refresh families
│   │   ├── department.service.js
│   │   ├── employee.service.js
│   │   ├── shift.service.js
│   │   ├── roster.service.js
│   │   ├── roster.generator.js      # pure deterministic generator (doc 06 §8.4)
│   │   ├── roster.validator.js      # single validation rule table (doc 06 §8.5)
│   │   ├── attendance.service.js
│   │   ├── attendance.calculator.js # deriveStatus + recompute (pure)
│   │   ├── attendance.backfill.js
│   │   ├── correction.service.js
│   │   ├── leave.service.js
│   │   ├── leave.calculator.js      # computeLeaveDays, balance math (pure)
│   │   ├── leaveType.service.js
│   │   ├── balance.service.js
│   │   ├── holiday.service.js
│   │   ├── notification.service.js
│   │   ├── report.service.js
│   │   ├── report.exporter.js       # csv/xlsx streaming writers
│   │   ├── dashboard.service.js
│   │   ├── audit.service.js
│   │   ├── settings.service.js
│   │   └── guards.js                # assertSelf / assertDepartmentScope / assertNotSelf
│   │
│   ├── models/
│   │   ├── index.js                 # registers all models, applies global soft-delete plugin
│   │   ├── user.model.js
│   │   ├── refreshToken.model.js
│   │   ├── department.model.js
│   │   ├── employee.model.js
│   │   ├── shift.model.js
│   │   ├── roster.model.js
│   │   ├── rosterEntry.model.js
│   │   ├── rosterVersion.model.js
│   │   ├── attendance.model.js
│   │   ├── attendancePunch.model.js
│   │   ├── attendanceCorrection.model.js
│   │   ├── leaveType.model.js
│   │   ├── leaveBalance.model.js
│   │   ├── leaveApplication.model.js
│   │   ├── holiday.model.js
│   │   ├── notification.model.js
│   │   ├── auditLog.model.js
│   │   ├── orgSettings.model.js
│   │   ├── counter.model.js
│   │   └── job.model.js
│   │
│   ├── events/
│   │   ├── emitter.js               # typed domain event bus
│   │   └── listeners/
│   │       ├── notification.listener.js
│   │       └── audit.listener.js
│   │
│   ├── channels/
│   │   ├── channel.interface.js     # send({to, subject, template, data})
│   │   ├── console.channel.js
│   │   ├── smtp.channel.js
│   │   └── index.js                 # selects channel from env + event allow-list
│   │
│   ├── jobs/
│   │   ├── scheduler.js             # registers cron tasks when ENABLE_SCHEDULER
│   │   ├── withJobLock.js
│   │   ├── attendance.materialize.job.js
│   │   ├── attendance.autoAbsent.job.js
│   │   ├── attendance.closeStaleSessions.job.js
│   │   ├── notify.missingPunchOut.job.js
│   │   ├── leave.yearRollover.job.js
│   │   ├── token.purgeExpired.job.js
│   │   └── roster.archive.job.js
│   │
│   ├── templates/                   # email bodies (plain text + minimal html)
│   │   ├── leaveSubmitted.js
│   │   ├── leaveDecided.js
│   │   ├── rosterPublished.js
│   │   └── missingPunchOut.js
│   │
│   ├── seeds/
│   │   ├── seed.js                  # idempotent orchestrator (npm run seed)
│   │   ├── 01.settings.seed.js
│   │   ├── 02.departments.seed.js
│   │   ├── 03.shifts.seed.js
│   │   ├── 04.leaveTypes.seed.js
│   │   ├── 05.holidays.seed.js
│   │   ├── 06.admin.seed.js
│   │   └── 07.demoEmployees.seed.js # optional demo dataset (DEV only)
│   │
│   ├── utils/
│   │   ├── time.js                  # THE timezone kernel (doc 06 §1)
│   │   ├── errors.js
│   │   ├── asyncHandler.js
│   │   ├── pagination.js
│   │   ├── redact.js                # strips secrets before audit/log
│   │   ├── sha256.js
│   │   ├── sanitize.js              # $-key stripping
│   │   └── csv.js
│   │
│   └── tests/
│       ├── setup.js                 # mongodb-memory-server with replica set
│       ├── helpers/
│       │   ├── factories.js         # createEmployee, createRoster, createLeave...
│       │   ├── auth.js              # loginAs(role)
│       │   └── time.js              # freeze clock
│       ├── unit/
│       │   ├── time.test.js
│       │   ├── attendance.calculator.test.js     # the 12-row truth table
│       │   ├── leave.calculator.test.js
│       │   ├── roster.generator.test.js          # determinism
│       │   └── roster.validator.test.js
│       ├── integration/
│       │   ├── auth.test.js
│       │   ├── rbac.test.js                       # T1–T14 of doc 02
│       │   ├── department.test.js
│       │   ├── employee.test.js
│       │   ├── shift.test.js
│       │   ├── roster.test.js
│       │   ├── attendance.test.js                 # night shift, duplicates, window
│       │   ├── correction.test.js
│       │   ├── leave.test.js                      # two-step, balance, overlap
│       │   ├── notification.test.js
│       │   ├── report.test.js
│       │   └── dashboard.test.js
│       └── jobs/
│           ├── autoAbsent.test.js
│           └── missingPunchOut.test.js
└── storage/                         # uploads (gitignored), served only via controller
```

### 1.1 Backend layering rules (review checklist)

| Rule                                                                                                                 | Why                  |
| -------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `controllers/` may import only `services/`, `utils/asyncHandler`, `utils/errors`                                     | Keeps HTTP thin      |
| `services/` may import `models/`, `utils/`, `events/`, `config/` — **never** `routes/` or `controllers/`             | Testability          |
| Only `utils/time.js` constructs `Date` from strings for business logic                                               | Timezone correctness |
| Only `services/audit.service.js` writes to `auditlogs`                                                               | Consistency          |
| Only `services/notification.service.js` + `events/listeners` emit socket/mail                                        | Single fan-out path  |
| No `console.*` — use `config/logger`                                                                                 | `NFR-M5`             |
| Every `router.METHOD` has `authenticate` unless in the public allow-list (`/auth/login`, `/auth/refresh`, `/health`) | Security by default  |

---

## 2. Frontend — `client/`

```
client/
├── index.html
├── package.json
├── vite.config.js                  # proxy /api → :5000, alias @ → src
├── tailwind.config.js              # design tokens: colours, spacing, shadows, fonts
├── postcss.config.js
├── .env.example                    # VITE_API_URL
├── eslint.config.js
└── src/
    ├── main.jsx
    ├── App.jsx                     # router + providers
    │
    ├── api/                        # one module per backend resource, thin axios wrappers
    │   ├── client.js               # axios instance, interceptors, refresh queue
    │   ├── auth.api.js
    │   ├── department.api.js
    │   ├── employee.api.js
    │   ├── shift.api.js
    │   ├── roster.api.js
    │   ├── attendance.api.js
    │   ├── correction.api.js
    │   ├── leave.api.js
    │   ├── leaveType.api.js
    │   ├── holiday.api.js
    │   ├── notification.api.js
    │   ├── report.api.js
    │   ├── dashboard.api.js
    │   ├── audit.api.js
    │   └── settings.api.js
    │
    ├── context/
    │   ├── AuthContext.jsx          # user, permissions, login/logout, token refresh
    │   ├── SocketContext.jsx        # socket lifecycle + reconnect
    │   ├── NotificationContext.jsx  # unread count, toast bridge
    │   ├── ToastContext.jsx
    │   └── SettingsContext.jsx      # org timezone, formats
    │
    ├── hooks/
    │   ├── useAuth.js
    │   ├── usePermission.js         # can('roster.publish')
    │   ├── useApi.js                # {data, loading, error, refetch} + abort
    │   ├── usePagination.js
    │   ├── useDebounce.js
    │   ├── useMediaQuery.js
    │   ├── useConfirm.js            # confirmation dialog promise
    │   ├── useCountdown.js          # punch elapsed timer
    │   └── useWeek.js               # week navigation (Mon..Sun)
    │
    ├── components/
    │   ├── ui/                      # the design system — every screen uses these
    │   │   ├── Button.jsx
    │   │   ├── IconButton.jsx
    │   │   ├── Input.jsx
    │   │   ├── Textarea.jsx
    │   │   ├── Select.jsx
    │   │   ├── MultiSelect.jsx
    │   │   ├── DatePicker.jsx
    │   │   ├── DateRangePicker.jsx
    │   │   ├── TimePicker.jsx
    │   │   ├── Checkbox.jsx
    │   │   ├── RadioGroup.jsx
    │   │   ├── Switch.jsx
    │   │   ├── FileInput.jsx
    │   │   ├── Modal.jsx
    │   │   ├── Drawer.jsx
    │   │   ├── ConfirmDialog.jsx
    │   │   ├── Tooltip.jsx
    │   │   ├── Popover.jsx
    │   │   ├── Dropdown.jsx
    │   │   ├── Tabs.jsx
    │   │   ├── Badge.jsx            # status vocabulary → colour mapping
    │   │   ├── Avatar.jsx
    │   │   ├── Card.jsx
    │   │   ├── StatCard.jsx
    │   │   ├── Table.jsx            # sorting, sticky header, responsive
    │   │   ├── Pagination.jsx
    │   │   ├── EmptyState.jsx
    │   │   ├── ErrorState.jsx
    │   │   ├── Skeleton.jsx         # + TableSkeleton, CardSkeleton, ChartSkeleton
    │   │   ├── Spinner.jsx
    │   │   ├── Toast.jsx
    │   │   ├── Alert.jsx
    │   │   ├── Breadcrumb.jsx
    │   │   ├── PageHeader.jsx
    │   │   └── index.js             # barrel export
    │   │
    │   ├── layout/
    │   │   ├── AppShell.jsx         # sidebar + topbar + <Outlet/>
    │   │   ├── Sidebar.jsx          # nav built from permissions
    │   │   ├── SidebarItem.jsx
    │   │   ├── Topbar.jsx
    │   │   ├── UserMenu.jsx
    │   │   ├── NotificationBell.jsx
    │   │   ├── NotificationPanel.jsx
    │   │   └── MobileNav.jsx
    │   │
    │   ├── charts/
    │   │   ├── AttendanceTrendChart.jsx
    │   │   ├── DepartmentDistributionChart.jsx
    │   │   ├── ShiftStaffingChart.jsx
    │   │   ├── LeaveUtilizationChart.jsx
    │   │   └── ChartCard.jsx
    │   │
    │   ├── roster/
    │   │   ├── RosterGrid.jsx        # 7 × N matrix
    │   │   ├── RosterCell.jsx        # draggable/droppable shift chip
    │   │   ├── ShiftChip.jsx
    │   │   ├── RosterToolbar.jsx     # dept, week, filters, generate, copy, publish
    │   │   ├── RosterValidationPanel.jsx  # errors vs warnings
    │   │   ├── RosterVersionDrawer.jsx
    │   │   └── ShiftPalette.jsx      # drag source
    │   │
    │   ├── attendance/
    │   │   ├── PunchCard.jsx         # state machine + elapsed timer
    │   │   ├── AttendanceStatusBadge.jsx
    │   │   ├── AttendanceTable.jsx
    │   │   ├── AttendanceFilters.jsx
    │   │   └── CorrectionRequestModal.jsx
    │   │
    │   ├── leave/
    │   │   ├── LeaveApplyModal.jsx
    │   │   ├── LeaveBalanceCards.jsx
    │   │   ├── LeaveTable.jsx
    │   │   ├── LeaveApprovalDrawer.jsx    # shows approvalSteps timeline
    │   │   ├── LeaveCalendar.jsx
    │   │   ├── LeaveTypeForm.jsx
    │   │   └── ApprovalTimeline.jsx
    │   │
    │   ├── employee/
    │   │   ├── EmployeeForm.jsx
    │   │   ├── EmployeeTable.jsx
    │   │   └── EmployeeProfileCard.jsx
    │   │
    │   ├── department/ DepartmentForm.jsx · DepartmentTable.jsx
    │   ├── shift/      ShiftForm.jsx · ShiftTable.jsx · ShiftChipPreview.jsx
    │   ├── report/     ReportFilters.jsx · ReportTable.jsx · ExportButtons.jsx
    │   └── common/     StatusBadge.jsx · DateRangeDisplay.jsx · InfoRow.jsx · RoleBadge.jsx
    │
    ├── layouts/                     # one shell per role (spec §15: separate navigation)
    │   ├── AdminLayout.jsx
    │   ├── ManagerLayout.jsx
    │   ├── EmployeeLayout.jsx
    │   └── AuthLayout.jsx           # login / change-password
    │
    ├── pages/
    │   ├── auth/
    │   │   ├── LoginPage.jsx
    │   │   └── ChangePasswordPage.jsx
    │   │
    │   ├── admin/
    │   │   ├── AdminDashboardPage.jsx
    │   │   ├── DepartmentsPage.jsx
    │   │   ├── EmployeesPage.jsx
    │   │   ├── EmployeeDetailPage.jsx
    │   │   ├── ShiftsPage.jsx
    │   │   ├── RosterPage.jsx
    │   │   ├── RosterHistoryPage.jsx
    │   │   ├── AttendancePage.jsx
    │   │   ├── CorrectionsPage.jsx
    │   │   ├── LeaveApplicationsPage.jsx
    │   │   ├── LeaveTypesPage.jsx
    │   │   ├── LeaveBalancesPage.jsx
    │   │   ├── HolidaysPage.jsx
    │   │   ├── ReportsPage.jsx
    │   │   ├── AuditLogsPage.jsx
    │   │   └── SettingsPage.jsx
    │   │
    │   ├── manager/
    │   │   ├── ManagerDashboardPage.jsx
    │   │   ├── TeamPage.jsx
    │   │   ├── TeamRosterPage.jsx
    │   │   ├── TeamAttendancePage.jsx
    │   │   ├── TeamCorrectionsPage.jsx
    │   │   ├── TeamLeaveApprovalsPage.jsx
    │   │   ├── TeamLeaveCalendarPage.jsx
    │   │   └── TeamReportsPage.jsx
    │   │
    │   ├── employee/
    │   │   ├── EmployeeDashboardPage.jsx
    │   │   ├── MyAttendancePage.jsx
    │   │   ├── MyRosterPage.jsx
    │   │   ├── MyLeavePage.jsx
    │   │   ├── MyProfilePage.jsx
    │   │   └── MyNotificationsPage.jsx
    │   │
    │   └── shared/
    │       ├── NotFoundPage.jsx
    │       ├── ForbiddenPage.jsx
    │       └── ServerErrorPage.jsx
    │
    ├── routes/
    │   ├── index.jsx                # createBrowserRouter tree
    │   ├── RequireAuth.jsx          # role gate + redirect
    │   └── paths.js                 # single source of route strings
    │
    ├── styles/
    │   ├── index.css                # tailwind directives + base layer
    │   └── tokens.css               # CSS variables mirrored in tailwind.config
    │
    └── utils/
        ├── formatDate.js            # Intl with org timezone, 12-hour AM/PM
        ├── formatDuration.js        # 8h 15m from minutes
        ├── statusMeta.js            # status → {label, tone, icon}
        ├── validation.js            # client-side zod mirrors (UX only)
        ├── permissions.js           # can() helper
        ├── cx.js                    # className joiner
        └── exportHelpers.js         # trigger file download from blob/stream
```

### 2.1 Frontend architectural rules

| Rule                                                    | Why                                                           |
| ------------------------------------------------------- | ------------------------------------------------------------- |
| **No `fetch`/`axios` outside `src/api/*`**              | One place for auth headers, refresh, error normalisation      |
| **No business rules in components**                     | Server is authoritative; UI mirrors validation only for UX    |
| **Permissions never inferred from role strings**        | Always `can('code')` from `/auth/me`                          |
| **Date display always through `utils/formatDate`**      | Org timezone consistency (`NFR-T2`)                           |
| **Every table has a responsive card fallback < 768 px** | `NFR-U5`                                                      |
| **Every data screen implements 4 states**               | loading skeleton · empty · error+retry · success (`NFR-U2`)   |
| **`ui/` components have no API imports**                | Presentational purity, reusable                               |
| **Role layouts share `AppShell`**                       | Navigation differs by permission list, not by duplicated code |

### 2.2 Route tree

```
/login                         AuthLayout
/change-password               AuthLayout (authenticated, mustChangePassword)

/admin                         AdminLayout  → dashboard, departments, employees, shifts,
                                             roster, roster-history, attendance, corrections,
                                             leaves, leave-types, leave-balances, holidays,
                                             reports, audit-logs, settings
/manager                       ManagerLayout → dashboard, team, team-roster, team-attendance,
                                              team-corrections, leave-approvals, leave-calendar, reports
/me                            EmployeeLayout → dashboard, attendance, roster, leave,
                                                profile, notifications
/403 /404 /500                 shared
```

`/` redirects by role after `GET /auth/me`.

### 2.3 Design tokens (`tailwind.config.js` theme)

| Token group | Values                                                                                                                                               |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Colours     | `primary` 50–900 (indigo-blue), `success` 500, `warning` 500, `danger` 500, `neutral` 50–900                                                         |
| Status      | `present` (green), `late` (amber), `absent` (red), `halfday` (orange), `leaveday` (violet), `weeklyoff` (slate), `holiday` (cyan), `pending` (amber) |
| Spacing     | 4 px base scale, container max-width `1440px`                                                                                                        |
| Radii       | `sm 4px`, `md 8px`, `lg 12px`, `xl 16px`                                                                                                             |
| Shadows     | `card`, `dropdown`, `modal`, `none` (4 levels)                                                                                                       |
| Typography  | `xs 12/16`, `sm 13/20`, `base 14/22`, `lg 16/24`, `xl 20/28`, `2xl 24/32` — **14 px base for enterprise density**                                    |
| Fonts       | `Inter` (UI), `JetBrains Mono` (codes/times)                                                                                                         |

### 2.4 Shared enum duplication policy

`server/src/config/constants.js` and `client/src/utils/statusMeta.js` both list statuses.
They are kept in sync manually (ADR-01) and a **test asserts that every enum value returned by the API
is present in the client's `statusMeta` map** (a rendering-safety test added in Phase 3).

---

## 3. Root scripts

```json
// package.json (root)
{
  "scripts": {
    "dev": "concurrently -n api,web -c blue,green \"npm --prefix server run dev\" \"npm --prefix client run dev\"",
    "build": "npm --prefix client run build",
    "test": "npm --prefix server test && npm --prefix client test",
    "seed": "npm --prefix server run seed",
    "lint": "npm --prefix server run lint && npm --prefix client run lint",
    "start": "npm --prefix server start"
  }
}
```
