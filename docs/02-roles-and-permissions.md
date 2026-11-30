# 02 — Roles, Permissions & Data Authorization

**Purpose:** the single source of truth for _who can do what, to whose data_. Every guard in the
backend and every route guard in the frontend is derived from this document. If code and this
document disagree, this document wins and the code is a bug.

**Spec references:** §2 (roles & permissions), §14 (security: "Never trust the role, employee ID,
department ID or attendance timestamp supplied by the frontend").

---

## 1. Role model

```mermaid
flowchart TD
    U[User account<br/>users.role] --> A[ADMIN<br/>HR Administrator]
    U --> M[MANAGER<br/>Department Manager]
    U --> E[EMPLOYEE]

    A --> A1[Global scope<br/>all departments, all employees]
    M --> M1[Department scope<br/>dept where manager OR<br/>reporting manager of employee]
    E --> E1[Self scope<br/>own employee document only]
```

| Role       | `scope`      | Scope resolution source                                                                   |
| ---------- | ------------ | ----------------------------------------------------------------------------------------- |
| `ADMIN`    | `GLOBAL`     | none                                                                                      |
| `MANAGER`  | `DEPARTMENT` | `departments.manager == employee._id` **OR** `employees.reportingManager == employee._id` |
| `EMPLOYEE` | `SELF`       | `user.employee == employee._id`                                                           |

> **A user's role is never taken from a request.** It is read from the verified access token, and the
> token's `role` is re-validated against the database user on refresh and on `GET /auth/me`. A role change
> increments `users.tokenVersion`, which invalidates every outstanding access token.

---

## 2. Permission codes

Permissions are named `<resource>.<action>`. They are declared once in
`server/src/config/permissions.js`, mapped to roles, and attached to routes via
`requirePermission('leave.decideFinal')`. Route-level and service-level checks reference the same codes.

| Group        | Codes                                                                                                                                                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth         | `auth.self`, `auth.manageSessions`                                                                                                                                                                                            |
| Department   | `department.read`, `department.create`, `department.update`, `department.deactivate`                                                                                                                                          |
| Employee     | `employee.read.self`, `employee.read.team`, `employee.read.all`, `employee.create`, `employee.update`, `employee.deactivate`, `employee.updateSelf`                                                                           |
| Shift        | `shift.read`, `shift.create`, `shift.update`, `shift.deactivate`                                                                                                                                                              |
| Roster       | `roster.read.self`, `roster.read.team`, `roster.read.all`, `roster.generate`, `roster.update`, `roster.publish`, `roster.history`                                                                                             |
| Attendance   | `attendance.punch` (self), `attendance.read.self`, `attendance.read.team`, `attendance.read.all`, `attendance.correct.request`, `attendance.correct.decide`                                                                   |
| Leave        | `leave.apply`, `leave.read.self`, `leave.read.team`, `leave.read.all`, `leave.decideManager`, `leave.decideFinal`, `leave.cancel`, `leave.cancelAfterApproval`, `leave.writeOff`, `leave.managePolicy`, `leave.adjustBalance` |
| Leave type   | `leaveType.read`, `leaveType.manage`                                                                                                                                                                                          |
| Holiday      | `holiday.read`, `holiday.manage`                                                                                                                                                                                              |
| Notification | `notification.read.self`, `notification.manageOwn`                                                                                                                                                                            |
| Report       | `report.read.team`, `report.read.all`, `report.export`                                                                                                                                                                        |
| Audit        | `audit.read.team`, `audit.read.all`                                                                                                                                                                                           |
| Settings     | `settings.read`, `settings.update`                                                                                                                                                                                            |
| User/Role    | `user.manageRole`, `user.resetPassword`                                                                                                                                                                                       |

---

## 3. Role → permission matrix

Legend: **✔** granted · **—** not granted · **S** granted but restricted to own records / own department.

| Resource · Action                                  | ADMIN          | MANAGER                                      | EMPLOYEE                           |
| -------------------------------------------------- | -------------- | -------------------------------------------- | ---------------------------------- |
| View own profile                                   | ✔              | ✔                                            | ✔                                  |
| Edit own contact details                           | ✔              | ✔                                            | ✔                                  |
| Edit own department / role / manager / code        | ✔              | —                                            | —                                  |
| **Departments**                                    |                |                                              |                                    |
| List / view departments                            | ✔              | S (own depts)                                | S (own dept)                       |
| Create department                                  | ✔              | —                                            | —                                  |
| Edit department                                    | ✔              | —                                            | —                                  |
| Deactivate department                              | ✔              | —                                            | —                                  |
| **Employees**                                      |                |                                              |                                    |
| List all employees                                 | ✔              | —                                            | —                                  |
| List own department employees                      | ✔              | ✔                                            | —                                  |
| View employee profile                              | ✔              | S (team)                                     | S (self)                           |
| Create employee                                    | ✔              | —                                            | —                                  |
| Update employee (dept, manager, role, designation) | ✔              | —                                            | —                                  |
| Deactivate / reactivate employee                   | ✔              | —                                            | —                                  |
| Reset employee password                            | ✔              | —                                            | —                                  |
| **Shifts**                                         |                |                                              |                                    |
| List / view shifts                                 | ✔              | ✔                                            | S (assigned only, via roster)      |
| Create / edit / deactivate shift                   | ✔              | —                                            | —                                  |
| **Roster**                                         |                |                                              |                                    |
| View own weekly roster                             | ✔              | ✔                                            | ✔                                  |
| View department roster                             | ✔              | S (own dept)                                 | —                                  |
| View all rosters                                   | ✔              | —                                            | —                                  |
| Generate roster                                    | ✔              | —                                            | —                                  |
| Edit roster cells / bulk assign                    | ✔              | —                                            | —                                  |
| Copy previous week                                 | ✔              | —                                            | —                                  |
| Publish roster                                     | ✔              | —                                            | —                                  |
| View revision history                              | ✔              | S (own dept, read-only)                      | —                                  |
| **Attendance**                                     |                |                                              |                                    |
| Punch in / punch out                               | ✔              | ✔                                            | ✔                                  |
| View own attendance                                | ✔              | ✔                                            | ✔                                  |
| View team attendance                               | ✔              | S (own dept)                                 | —                                  |
| View all attendance                                | ✔              | —                                            | —                                  |
| Submit correction request                          | ✔              | ✔                                            | ✔                                  |
| Decide correction request                          | ✔              | S (team, not own)                            | —                                  |
| Directly edit an attendance record                 | —              | —                                            | —                                  |
| Unlock / re-open a locked period                   | ✔              | —                                            | —                                  |
| **Leave**                                          |                |                                              |                                    |
| Apply for leave                                    | ✔              | ✔                                            | ✔                                  |
| View own leave applications + balance              | ✔              | ✔                                            | ✔                                  |
| View team leave applications                       | ✔              | S (team)                                     | —                                  |
| View all leave applications                        | ✔              | —                                            | —                                  |
| Manager-level decision (step 1)                    | ✔ _(fallback)_ | S (team, not own)                            | —                                  |
| Final decision (step 2)                            | ✔              | —                                            | —                                  |
| Cancel own pending leave                           | ✔              | ✔                                            | ✔                                  |
| Cancel after final approval                        | ✔              | —                                            | —                                  |
| Adjust employee leave balance                      | ✔              | —                                            | —                                  |
| Manage leave policy / leave types                  | ✔              | —                                            | —                                  |
| **Calendar & holidays**                            |                |                                              |                                    |
| View department leave calendar                     | ✔              | S (own dept)                                 | S (own dept, non-sensitive detail) |
| View holidays                                      | ✔              | ✔                                            | ✔                                  |
| Manage holidays                                    | ✔              | —                                            | —                                  |
| **Notifications**                                  |                |                                              |                                    |
| Read / mark own notifications                      | ✔              | ✔                                            | ✔                                  |
| **Reports**                                        |                |                                              |                                    |
| Team attendance / leave / roster reports           | ✔              | S (own dept)                                 | —                                  |
| All reports + overtime + utilization               | ✔              | —                                            | —                                  |
| Export CSV / XLSX                                  | ✔              | S (own dept, same scope)                     | —                                  |
| **Audit logs**                                     |                |                                              |                                    |
| View audit logs                                    | ✔              | S (own dept, attendance/leave entities only) | —                                  |
| **Settings / user admin**                          |                |                                              |                                    |
| View org settings                                  | ✔              | —                                            | —                                  |
| Update org settings                                | ✔              | —                                            | —                                  |
| Change another user's role                         | ✔              | —                                            | —                                  |

### 3.1 Deliberate denials (negative requirements)

These are requirements, not omissions. Each MUST have a test asserting `403`.

| #   | Denial                                                                                              | Reason                                                                                             |
| --- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| N1  | Manager reads/edits another department's employees, rosters, attendance, or leaves.                 | Spec §2B: "Manager must not modify other departments or access unauthorized employee information." |
| N2  | Employee reads another employee's attendance, leave, balance, or profile.                           | Spec §2C: "Employee has access only to their personal account."                                    |
| N3  | Employee modifies attendance, assigned shift, or leave decision.                                    | Spec §2C, explicit.                                                                                |
| N4  | Manager or employee publishes a roster, creates a shift, edits a department.                        | Admin-only per spec §2A.                                                                           |
| N5  | Any user approves their own leave or their own attendance correction.                               | Separation of duties.                                                                              |
| N6  | Manager performs the **final** leave approval, or edits leave policy/balance.                       | Spec §2A/§7 step 5 (Admin/HR only).                                                                |
| N7  | Client-supplied `employeeId`, `departmentId`, `role`, or `punchedAt` changes the target of a write. | Spec §14, explicit.                                                                                |
| N8  | Employee supplies a leave `totalDays` that differs from the server computation.                     | Server recomputes; client value discarded.                                                         |
| N9  | Any role deletes audit logs, raw punches, published roster versions, or approval history.           | Immutability requirements.                                                                         |
| N10 | A deactivated employee logs in or refreshes a token.                                                | Spec: deactivation must be effective immediately.                                                  |

---

## 4. Authorization enforcement (three layers)

```mermaid
flowchart LR
    R[HTTP request] --> T[1. authenticate<br/>verify JWT + tokenVersion + isActive]
    T --> P[2. requirePermission / requireRole<br/>coarse gate on the route]
    P --> V[3. validate<br/>Zod body/query/params]
    V --> C[Controller<br/>maps request to a DTO]
    C --> S[4. Service guard<br/>assertSelf / assertDepartmentScope / assertManagerOf]
    S --> Q[5. Scoped query<br/>filter built FROM actor scope]
    Q --> DB[(MongoDB)]
```

**Layer 1 — `authenticate`.** Parses `Authorization: Bearer <jwt>`, verifies signature and expiry,
loads the user (`isActive`, `tokenVersion`), and attaches `req.auth = { userId, role, employeeId,
departmentId, scope }`. Fails `401`.

**Layer 2 — `requirePermission(code)`.** Checks the static role→permission map. Fails `403
FORBIDDEN`. This is a _coarse_ gate only; it never substitutes for Layer 5.

**Layer 3 — `validate(schema)`.** Zod validation. Strips unknown keys, coerces nothing silently, and
rejects `$`-prefixed keys. **Forbidden-by-contract fields** (`role`, `employeeId`, `departmentId`,
`punchedAt`, `status` on employee-facing routes) are not in the schema, so they cannot pass through.

**Layer 4 — service guard.** Resource-level ownership:

```js
// server/src/services/guards.js  (contract only — implemented in Phase 3)
assertSelf(actor, employeeId); // EMPLOYEE role: target must equal actor.employeeId
assertDepartmentScope(actor, employee); // MANAGER: employee.reportingManager or department matches
assertManagerOf(actor, employee); // step-1 leave / correction decisions
assertNotSelf(actor, subjectUserId); // no self-approval
assertDepartmentActive(departmentId); // cannot write into a deactivated department
```

**Layer 5 — scoped query.** The service never trusts an incoming department filter. It intersects the
requested filter with the actor's scope:

```js
// illustrative contract
const scopeFilter = scopeOf(actor); // {} for ADMIN | { department: { $in: ids } } for MANAGER | { _id: actor.employeeId } for EMPLOYEE
const filter = { ...requestedFilter, ...scopeFilter }; // actor scope always wins
```

> **Rule:** if a route accepts `?departmentId=…`, the service merges it with the scope using `$and`
> semantics, never replacement. A Manager requesting `?departmentId=<other>` gets an empty result set
> **and** the request is logged at `warn` as an authorization probe.

---

## 5. Department scope resolution (Manager)

A Manager's scope is computed once per request and cached for the request lifetime:

1. `managed` = departments where `departments.manager == actor.employeeId` and `status == ACTIVE`.
2. `supervised` = departments of employees where `employees.reportingManager == actor.employeeId`.
3. `scopeDepartmentIds = unique(managed ∪ supervised)`.
4. `scopeEmployeeIds` is **not** materialised eagerly; queries filter by `department ∈ scopeDepartmentIds`
   and, for action-level operations (leave step 1, corrections), by
   `reportingManager == actor.employeeId`.
5. If the manager is deactivated or removed as manager, the scope shrinks on the next request. Pending
   step-1 approvals belonging to the manager become **orphaned** and are reassigned to Admin (see
   [10-edge-cases-and-rules.md](./10-edge-cases-and-rules.md#ec-14)).

**Manager with no department** → scope is empty → all list endpoints return `[]`, all detail endpoints
`403`. This is correct and must not be special-cased.

---

## 6. Frontend authorization

- Route guards (`<RequireAuth allow={['ADMIN']} />`) mirror the matrix and are **navigation
  convenience only** — they are not a security control.
- The permission list from `GET /auth/me` drives rendering (`can('roster.publish')`). Unknown/absent
  permission → element not rendered.
- Sidebar sections are derived from the permission list, so backend changes propagate without
  frontend redeploys.
- The SPA MUST render a `403` screen (not a blank page) when an API returns `403`, and a `401`
  handler triggers one silent refresh, then redirects to login.

---

## 7. Role-change and deactivation protocol

| Event                        | Server actions                                                                                                                                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Role changed                 | `users.role` updated · `users.tokenVersion++` · all refresh families revoked · audit entry `USER_ROLE_CHANGED` · socket emits `role:ADMIN` room refresh                                                    |
| Employee deactivated         | `employees.status = INACTIVE` · `users.isActive = false` · refresh families revoked · open sessions closed with `AUTO_CLOSED` · removed from `DRAFT` rosters (flagged, not silently deleted) · audit entry |
| Manager removed / reassigned | Re-resolve `departments.manager`; reassign or escalate pending step-1 approvals; notify new manager                                                                                                        |
| Department deactivated       | Blocked while active employees or open rosters exist (DEP-04)                                                                                                                                              |

---

## 8. Permission test matrix (must exist in Phase 3)

| #   | Actor            | Action                                                         | Expected                                            |
| --- | ---------------- | -------------------------------------------------------------- | --------------------------------------------------- |
| T1  | Employee         | `GET /employees/:otherId`                                      | `403`                                               |
| T2  | Employee         | `POST /attendance/corrections` for another employee            | `403`                                               |
| T3  | Employee         | `PUT /leaves/:id/manager-decision`                             | `403`                                               |
| T4  | Employee         | `POST /rosters/:id/publish`                                    | `403`                                               |
| T5  | Manager          | `GET /employees?departmentId=<other>`                          | `200` + empty set + `warn` log                      |
| T6  | Manager          | `GET /departments/<other>/attendance`                          | `403`                                               |
| T7  | Manager          | `PUT /leaves/:otherDeptLeave/manager-decision`                 | `403`                                               |
| T8  | Manager          | `PUT /leaves/:ownLeave/manager-decision`                       | `403 SELF_APPROVAL_FORBIDDEN`                       |
| T9  | Manager          | `POST /shifts`                                                 | `403`                                               |
| T10 | Admin            | any listed action                                              | `2xx`                                               |
| T11 | Deactivated user | `GET /auth/me` with a still-valid access token                 | `401 ACCOUNT_DISABLED`                              |
| T12 | Any              | `PATCH /attendance/:id` (no such route exists)                 | `404`                                               |
| T13 | Employee         | `POST /attendance/punch-in` with `{ punchedAt: '2020-01-01' }` | `201` with server timestamp (field ignored)         |
| T14 | Employee         | `POST /leaves` with `{ totalDays: 99 }`                        | `201` or `422` based on **computed** days, never 99 |
