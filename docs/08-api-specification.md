# 08 — API Specification

**Base path:** `/api/v1` · **Auth:** `Authorization: Bearer <accessToken>` unless marked _public_.
**Response envelope:** see [05-HLD §4](./05-hld-architecture.md#4-request-lifecycle).
**All ids are MongoDB ObjectId strings.** All dates in query params are `YYYY-MM-DD` strings and are
interpreted in `ORG_TIMEZONE`. All timestamps in responses are ISO-8601 UTC (`…Z`).

Legend for the **Role** column: `A` = Admin, `M` = Manager (scoped), `E` = Employee (self only),
`–` = public.

---

## 1. Auth — `/auth`

| #   | Method | Path                    | Role   | Purpose                                      |
| --- | ------ | ----------------------- | ------ | -------------------------------------------- |
| 1.1 | POST   | `/auth/login`           | –      | Email + password login                       |
| 1.2 | POST   | `/auth/refresh`         | cookie | Rotate refresh token, issue new access token |
| 1.3 | POST   | `/auth/logout`          | A/M/E  | Revoke current refresh family                |
| 1.4 | GET    | `/auth/me`              | A/M/E  | Resolved identity + permissions              |
| 1.5 | POST   | `/auth/change-password` | A/M/E  | Change own password                          |
| 1.6 | POST   | `/auth/logout-all`      | A/M/E  | Revoke every session (all families)          |

**1.1 Request**

```json
{ "email": "admin@example.com", "password": "Str0ng!Pass" }
```

**1.1 Response 200**

```json
{
  "success": true,
  "data": {
    "accessToken": "eyJhbGciOi…",
    "user": {
      "id": "65f…",
      "role": "ADMIN",
      "email": "admin@example.com",
      "employee": {
        "id": "65f…",
        "employeeCode": "EMP-0001",
        "firstName": "Aarav",
        "lastName": "Sharma",
        "department": { "id": "65f…", "name": "HR", "code": "HR" },
        "designation": "HR Manager"
      },
      "permissions": ["employee.read.all", "roster.publish", "…"],
      "mustChangePassword": false
    }
  }
}
```

Errors: `401 INVALID_CREDENTIALS`, `429 ACCOUNT_LOCKED`.

**1.4 Response 200** — same `user` shape as above plus:

```json
{
  "scope": "GLOBAL",
  "departmentIds": [],
  "features": { "emailEnabled": false }
}
```

**1.2** requires the `refresh_token` cookie; returns `{ accessToken }` + a rotated cookie.
Errors: `401 INVALID_REFRESH`, `401 TOKEN_REUSE_DETECTED`, `401 ACCOUNT_DISABLED`.

---

## 2. Departments — `/departments`

| #   | Method | Path                         | Role  | Purpose                               |
| --- | ------ | ---------------------------- | ----- | ------------------------------------- |
| 2.1 | GET    | `/departments`               | A/M/E | List (scoped for M/E)                 |
| 2.2 | GET    | `/departments/:id`           | A/M/E | Detail with counts                    |
| 2.3 | POST   | `/departments`               | A     | Create                                |
| 2.4 | PATCH  | `/departments/:id`           | A     | Update                                |
| 2.5 | PATCH  | `/departments/:id/status`    | A     | Activate / deactivate                 |
| 2.6 | GET    | `/departments/:id/employees` | A/M   | Employees of a department (paginated) |
| 2.7 | GET    | `/departments/options`       | A     | `{id, name, code}` for selects        |

**2.1 Query:** `?search=&status=ACTIVE|INACTIVE&page=1&limit=20&sort=name:asc`
**2.1 Response 200**

```json
{
  "success": true,
  "data": [
    {
      "id": "65f…",
      "name": "IT",
      "code": "IT",
      "description": "…",
      "head": { "id": "65f…", "name": "Rohan Verma" },
      "manager": { "id": "65f…", "name": "Priya Nair" },
      "employeeCount": 24,
      "status": "ACTIVE",
      "createdAt": "2026-01-04T09:12:00.000Z"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 5, "totalPages": 1 }
}
```

**2.3 Request:** `{ name, code, description?, headId?, managerId? }` → `201` · `409 DUPLICATE_CODE`
**2.5 Request:** `{ status: "INACTIVE" }` → `409 DEPARTMENT_NOT_EMPTY`

---

## 3. Employees — `/employees`

| #    | Method | Path                                | Role                  | Purpose                                               |
| ---- | ------ | ----------------------------------- | --------------------- | ----------------------------------------------------- |
| 3.1  | GET    | `/employees`                        | A (M scoped)          | List with search/filters                              |
| 3.2  | GET    | `/employees/:id`                    | A / M(team) / E(self) | Detail                                                |
| 3.3  | POST   | `/employees`                        | A                     | Create (returns one-time temp password)               |
| 3.4  | PATCH  | `/employees/:id`                    | A                     | Update (incl. department/manager/role)                |
| 3.5  | PATCH  | `/employees/me`                     | A/M/E                 | Update own contact details only                       |
| 3.6  | PATCH  | `/employees/:id/status`             | A                     | Deactivate / reactivate                               |
| 3.7  | POST   | `/employees/:id/reset-password`     | A                     | Issue temp password                                   |
| 3.8  | GET    | `/employees/:id/attendance-summary` | A / M(team) / E(self) | Monthly summary                                       |
| 3.9  | GET    | `/employees/options`                | A/M                   | Lightweight list for selects (`?departmentId=&role=`) |
| 3.10 | POST   | `/employees/import`                 | A                     | CSV bulk import (`?dryRun=true`)                      |

**3.1 Query:** `?search=&departmentId=&role=&status=ACTIVE&page=1&limit=20&sort=employeeCode:asc`
**3.3 Request**

```json
{
  "firstName": "Meera",
  "lastName": "Iyer",
  "email": "meera.iyer@example.com",
  "departmentId": "65f…",
  "designation": "Software Engineer",
  "reportingManagerId": "65f…",
  "role": "EMPLOYEE",
  "joinDate": "2026-12-01",
  "phone": "+91 98765 43210",
  "weeklyOffDays": [0, 6],
  "defaultShiftId": "65f…"
}
```

**3.3 Response 201**

```json
{
  "success": true,
  "data": {
    "employee": { "id": "65f…", "employeeCode": "EMP-0025", "…": "…" },
    "credentials": {
      "email": "meera.iyer@example.com",
      "temporaryPassword": "Xy7#kLm9Qa",
      "mustChangePassword": true
    }
  }
}
```

Errors: `409 DUPLICATE_EMAIL`, `422 VALIDATION_ERROR`, `422 CIRCULAR_REPORTING`,
`422 REPORTING_MANAGER_ROLE`.

**3.5 Request (whitelist only):** `{ phone?, address?, emergencyContact?, avatarFileId? }`
— any other key is stripped by validation; attempting `departmentId` returns `422 VALIDATION_ERROR`.

**3.8 Response 200**

```json
{
  "success": true,
  "data": {
    "month": "2026-11",
    "employeeId": "65f…",
    "present": 18,
    "late": 3,
    "absent": 2,
    "halfDay": 1,
    "leave": 2,
    "weeklyOff": 8,
    "holiday": 1,
    "totalWorkedMinutes": 8640,
    "overtimeMinutes": 240,
    "days": [
      {
        "workDate": "2026-11-24",
        "status": "LATE",
        "lateMinutes": 12,
        "firstInAt": "2026-11-24T06:12:00.000Z",
        "lastOutAt": "2026-11-24T14:05:00.000Z",
        "workedMinutes": 473
      }
    ]
  }
}
```

---

## 4. Shifts — `/shifts`

| #   | Method | Path                 | Role | Purpose                                            |
| --- | ------ | -------------------- | ---- | -------------------------------------------------- |
| 4.1 | GET    | `/shifts`            | A/M  | List (`?status=&search=`)                          |
| 4.2 | GET    | `/shifts/:id`        | A/M  | Detail incl. derived `grossMinutes`, `paidMinutes` |
| 4.3 | POST   | `/shifts`            | A    | Create                                             |
| 4.4 | PATCH  | `/shifts/:id`        | A    | Update                                             |
| 4.5 | PATCH  | `/shifts/:id/status` | A    | Activate / deactivate                              |
| 4.6 | GET    | `/shifts/today`      | E    | Today's shift for the caller (`shiftSource`)       |

**4.3 Request**

```json
{
  "name": "Night",
  "code": "C",
  "startTime": "22:00",
  "endTime": "06:00",
  "breakMinutes": 60,
  "graceMinutes": 15,
  "minStaffing": 3,
  "maxStaffing": 8,
  "colour": "#4C1D95"
}
```

**4.3 Response 201** includes `"crossesMidnight": true`, `"grossMinutes": 480`, `"paidMinutes": 420`.
Errors: `422 VALIDATION_ERROR`, `409 DUPLICATE_CODE`, `409 SHIFT_IN_USE` (on status change).

**4.6 Response 200**

```json
{
  "success": true,
  "data": {
    "workDate": "2026-11-24",
    "shift": {
      "id": "65f…",
      "name": "Night",
      "code": "C",
      "startTime": "22:00",
      "endTime": "06:00",
      "startAt": "2026-11-24T16:30:00.000Z",
      "endAt": "2026-11-25T00:30:00.000Z"
    },
    "shiftSource": "ROSTER",
    "isWeeklyOff": false,
    "isHoliday": false,
    "onLeave": false,
    "attendanceStatus": "NOT_STARTED",
    "canPunchIn": true,
    "canPunchOut": false
  }
}
```

---

## 5. Rosters — `/rosters`

| #    | Method | Path                              | Role             | Purpose                                                 |
| ---- | ------ | --------------------------------- | ---------------- | ------------------------------------------------------- |
| 5.1  | GET    | `/rosters`                        | A (M scoped)     | List by department/week                                 |
| 5.2  | GET    | `/rosters/:id`                    | A / M(own dept)  | Header detail                                           |
| 5.3  | GET    | `/rosters/:id/matrix`             | A / M(own dept)  | **Grid payload** (employees × 7 days)                   |
| 5.4  | POST   | `/rosters`                        | A                | Create empty header for `{departmentId, weekStart}`     |
| 5.5  | PUT    | `/rosters/:id/cells`              | A                | Set one cell                                            |
| 5.6  | PUT    | `/rosters/:id/cells/bulk`         | A                | Set many cells / many employees                         |
| 5.7  | POST   | `/rosters/:id/copy-previous-week` | A                | Clone prior week                                        |
| 5.8  | POST   | `/rosters/:id/generate`           | A                | Auto-generate (always DRAFT)                            |
| 5.9  | POST   | `/rosters/:id/validate`           | A                | Dry-run validation                                      |
| 5.10 | POST   | `/rosters/:id/publish`            | A                | Validate + publish + notify                             |
| 5.11 | POST   | `/rosters/:id/reopen`             | A                | PUBLISHED → DRAFT (new version)                         |
| 5.12 | GET    | `/rosters/:id/versions`           | A / M(read-only) | Revision history                                        |
| 5.13 | GET    | `/rosters/:id/versions/:version`  | A                | Snapshot + diff                                         |
| 5.14 | GET    | `/rosters/my-week`                | E                | Caller's own week (`?weekStart=`)                       |
| 5.15 | GET    | `/rosters/conflicts`              | A                | All open roster conflicts (`?weekStart=&departmentId=`) |

**5.3 Response 200**

```json
{
  "success": true,
  "data": {
    "roster": {
      "id": "65f…",
      "department": { "id": "65f…", "name": "IT" },
      "weekStart": "2026-11-23",
      "weekEnd": "2026-11-29",
      "isoWeek": "2026-W48",
      "status": "DRAFT",
      "version": 3
    },
    "days": [
      { "date": "2026-11-23", "dayOfWeek": 1, "isHoliday": false },
      { "date": "2026-11-24", "dayOfWeek": 2, "isHoliday": false },
      {
        "date": "2026-11-25",
        "dayOfWeek": 3,
        "isHoliday": true,
        "holidayName": "Guru Nanak Jayanti"
      },
      { "date": "2026-11-26", "dayOfWeek": 4, "isHoliday": false },
      { "date": "2026-11-27", "dayOfWeek": 5, "isHoliday": false },
      { "date": "2026-11-28", "dayOfWeek": 6, "isHoliday": false },
      { "date": "2026-11-29", "dayOfWeek": 0, "isHoliday": false }
    ],
    "employees": [
      {
        "id": "65f…",
        "employeeCode": "EMP-0012",
        "name": "Arjun Rao",
        "designation": "DevOps Engineer",
        "cells": [
          {
            "date": "2026-11-23",
            "type": "SHIFT",
            "shift": { "id": "65f…", "code": "A", "name": "Morning" }
          },
          {
            "date": "2026-11-24",
            "type": "SHIFT",
            "shift": { "id": "65f…", "code": "C", "name": "Night" }
          },
          { "date": "2026-11-25", "type": "HOLIDAY", "shift": null },
          { "date": "2026-11-26", "type": "OFF", "shift": null },
          {
            "date": "2026-11-27",
            "type": "SHIFT",
            "shift": { "id": "65f…", "code": "B", "name": "Evening" }
          },
          { "date": "2026-11-28", "type": "OFF", "shift": null },
          { "date": "2026-11-29", "type": "OFF", "shift": null }
        ],
        "conflicts": [
          {
            "code": "INSUFFICIENT_REST",
            "severity": "error",
            "message": "Only 0h rest between 2026-11-23 Night and 2026-11-24 Morning",
            "date": "2026-11-24"
          }
        ]
      }
    ],
    "staffing": [
      {
        "date": "2026-11-23",
        "shiftId": "65f…",
        "code": "A",
        "assigned": 4,
        "min": 3,
        "max": 8,
        "status": "OK"
      },
      {
        "date": "2026-11-23",
        "shiftId": "65f…",
        "code": "C",
        "assigned": 1,
        "min": 3,
        "max": 8,
        "status": "UNDER_STAFFED"
      }
    ],
    "summary": {
      "errors": 1,
      "warnings": 2,
      "assignedCells": 42,
      "offCells": 18
    }
  }
}
```

**5.5 Request**

```json
{
  "employeeId": "65f…",
  "date": "2026-11-24",
  "type": "SHIFT",
  "shiftId": "65f…",
  "version": 3
}
```

`type: "OFF"` → `shiftId` must be omitted. `type: "HOLIDAY"` → requires a declared holiday on that date.

**5.5 Response 200**

```json
{
  "success": true,
  "data": {
    "version": 4,
    "cell": { "date": "2026-11-24", "type": "SHIFT", "shiftId": "65f…" },
    "warnings": [
      {
        "code": "UNDER_STAFFED",
        "message": "Shift C has 2 of 3 required staff"
      }
    ]
  }
}
```

Errors: `409 SHIFT_OVERLAP`, `409 INSUFFICIENT_REST`, `409 EMPLOYEE_ON_LEAVE`, `409 STALE_ROSTER`,
`422 DATE_OUTSIDE_WEEK`, `422 INVALID_CELL_TYPE`.

**5.6 Request**

```json
{
  "employeeIds": ["65f…", "65f…"],
  "date": "2026-11-26",
  "type": "SHIFT",
  "shiftId": "65f…",
  "version": 4
}
```

**5.9 Response 200**

```json
{
  "success": true,
  "data": {
    "errors": [
      {
        "code": "SHIFT_OVERLAP",
        "employeeId": "65f…",
        "date": "2026-11-24",
        "message": "…"
      }
    ],
    "warnings": [
      {
        "code": "UNDER_STAFFED",
        "date": "2026-11-23",
        "shiftCode": "C",
        "required": 3,
        "assigned": 1
      }
    ],
    "canPublish": false
  }
}
```

**5.10 Request:** `{ "version": 5, "notes": "Week 48 final" }`
**5.10 Response 200:** `{ data: { id, status: "PUBLISHED", version: 6, publishedAt, notifiedEmployees: 24, warnings: [...] } }`
Errors: `409 ROSTER_HAS_ERRORS` (with `details.errors`), `409 STALE_ROSTER`, `409 ALREADY_PUBLISHED`.

**5.12 Response 200**

```json
{
  "success": true,
  "data": [
    {
      "version": 6,
      "publishedBy": { "id": "65f…", "name": "Aarav Sharma" },
      "publishedAt": "2026-11-21T11:02:00.000Z",
      "recipientCount": 24,
      "checksum": "9f2c…",
      "diff": { "added": 2, "removed": 1, "changed": 3 }
    }
  ]
}
```

**5.14 Response 200**

```json
{
  "success": true,
  "data": {
    "weekStart": "2026-11-23",
    "days": [
      {
        "date": "2026-11-23",
        "type": "SHIFT",
        "shiftCode": "A",
        "shiftName": "Morning",
        "startTime": "06:00",
        "endTime": "14:00"
      },
      {
        "date": "2026-11-24",
        "type": "SHIFT",
        "shiftCode": "C",
        "shiftName": "Night",
        "startTime": "22:00",
        "endTime": "06:00",
        "crossesMidnight": true
      },
      {
        "date": "2026-11-25",
        "type": "HOLIDAY",
        "holidayName": "Guru Nanak Jayanti"
      },
      { "date": "2026-11-28", "type": "OFF" }
    ],
    "hoursThisWeek": 40
  }
}
```

---

## 6. Attendance — `/attendance`

| #    | Method | Path                       | Role      | Purpose                           |
| ---- | ------ | -------------------------- | --------- | --------------------------------- | ------ |
| 6.1  | POST   | `/attendance/punch-in`     | A/M/E     | Punch in (server timestamp)       |
| 6.2  | POST   | `/attendance/punch-out`    | A/M/E     | Punch out                         |
| 6.3  | GET    | `/attendance/today`        | A/M/E     | Caller's today state (punch card) |
| 6.4  | GET    | `/attendance/me`           | A/M/E     | Own history (`?from=&to=`)        |
| 6.5  | GET    | `/attendance/day`          | A/M       | Day sheet for a department/date   |
| 6.6  | GET    | `/attendance`              | A/M       | List with filters (report view)   |
| 6.7  | GET    | `/attendance/:id`          | A/M(team) | Detail incl. sessions + punches   |
| 6.8  | PATCH  | `/attendance/:id/overtime` | A/M       | Approve / reject overtime         |
| 6.9  | PATCH  | `/attendance/:id/lock`     | A         | Lock a record (payroll period)    |
| 6.10 | GET    | `/attendance/export`       | A/M       | CSV/XLSX stream (`?format=csv     | xlsx`) |

**6.1 Request** — empty body. Any `punchedAt` field is rejected as unknown (stripped).
**6.1 Response 201**

```json
{
  "success": true,
  "data": {
    "id": "65f…",
    "workDate": "2026-11-24",
    "status": "PRESENT",
    "firstInAt": "2026-11-24T00:31:12.000Z",
    "shift": { "code": "A", "startTime": "06:00", "endTime": "14:00" },
    "elapsedMinutes": 0
  }
}
```

Errors: `409 ALREADY_PUNCHED_IN`, `409 OUTSIDE_PUNCH_WINDOW` (with `details.allowedFrom/allowedTo`),
`409 WEEKLY_OFF_TODAY`, `409 HOLIDAY_TODAY`, `409 ON_LEAVE_TODAY`, `403 ACCOUNT_DISABLED`.

**6.2 Response 200**

```json
{
  "success": true,
  "data": {
    "id": "65f…",
    "workDate": "2026-11-24",
    "status": "LATE",
    "scheduledPaidMinutes": 420,
    "workedMinutes": 470,
    "breakMinutes": 60,
    "lateMinutes": 12,
    "earlyMinutes": 0,
    "overtimeMinutes": 50,
    "overtimeApproved": false,
    "firstInAt": "2026-11-24T00:42:00.000Z",
    "lastOutAt": "2026-11-24T08:52:00.000Z",
    "sessions": [{ "inAt": "…", "outAt": "…", "closed": true }]
  }
}
```

Errors: `409 NO_OPEN_SESSION`, `409 SESSION_AUTO_CLOSED`, `409 OUTSIDE_PUNCH_WINDOW`.

**6.5 Query:** `?departmentId=&date=2026-11-24&employeeId=&status=` — returns **every** employee expected
to work that day (gap-filled from the roster) so the UI never shows a missing row:

```json
{
  "success": true,
  "data": {
    "date": "2026-11-24",
    "summary": {
      "total": 24,
      "present": 18,
      "late": 3,
      "absent": 1,
      "leave": 1,
      "weeklyOff": 1,
      "holiday": 0
    },
    "rows": [
      {
        "employeeId": "65f…",
        "employeeCode": "EMP-0012",
        "name": "Arjun Rao",
        "shiftCode": "A",
        "status": "LATE",
        "firstInAt": "…",
        "lastOutAt": "…",
        "workedMinutes": 470,
        "lateMinutes": 12,
        "overtimeMinutes": 50,
        "hasOpenSession": false,
        "hasCorrection": false,
        "attendanceId": "65f…"
      }
    ]
  }
}
```

**6.8 Request:** `{ "approved": true }` → audited as `OVERTIME_APPROVED`.

---

## 7. Attendance corrections — `/attendance/corrections`

| #   | Method | Path                                   | Role                  | Purpose                         |
| --- | ------ | -------------------------------------- | --------------------- | ------------------------------- |
| 7.1 | POST   | `/attendance/corrections`              | A/M/E                 | Submit (self)                   |
| 7.2 | GET    | `/attendance/corrections`              | A / M(team) / E(self) | List (`?status=&from=&to=`)     |
| 7.3 | GET    | `/attendance/corrections/:id`          | A / M(team) / E(self) | Detail with timeline            |
| 7.4 | PUT    | `/attendance/corrections/:id/decision` | A / M(team, not self) | Approve / reject                |
| 7.5 | DELETE | `/attendance/corrections/:id`          | A/M/E                 | Cancel a pending request (self) |

**7.1 Request**

```json
{
  "workDate": "2026-11-22",
  "type": "MISSING_PUNCH_OUT",
  "requestedInAt": "2026-11-22T02:31:00.000Z",
  "requestedOutAt": "2026-11-22T10:32:00.000Z",
  "reason": "Biometric device was offline in the evening shift."
}
```

**7.1 Response 201:** `{ id, status: "PENDING_MANAGER", workDate, originalValues: {...} }`
Errors: `409 DUPLICATE_CORRECTION`, `404 NOT_FOUND` (no attendance record), `422 VALIDATION_ERROR`.

**7.4 Request:** `{ "decision": "APPROVED", "comment": "Verified with security log." }`
**7.4 Response 200**

```json
{
  "success": true,
  "data": {
    "id": "65f…",
    "status": "APPROVED",
    "appliedAt": "2026-11-23T05:10:00.000Z",
    "attendance": {
      "workDate": "2026-11-22",
      "status": "PRESENT",
      "workedMinutes": 481,
      "lateMinutes": 1
    },
    "originalValues": {
      "firstInAt": "…",
      "lastOutAt": null,
      "workedMinutes": 0,
      "status": "ABSENT"
    }
  }
}
```

Errors: `403 FORBIDDEN`, `403 SELF_APPROVAL_FORBIDDEN`, `409 INVALID_STATE_TRANSITION`.

---

## 8. Leave — `/leaves`

| #    | Method | Path                           | Role                  | Purpose                                     |
| ---- | ------ | ------------------------------ | --------------------- | ------------------------------------------- |
| 8.1  | POST   | `/leaves`                      | A/M/E                 | Apply                                       |
| 8.2  | GET    | `/leaves`                      | A / M(team) / E(self) | List (`?status=&from=&to=&employeeId=`)     |
| 8.3  | GET    | `/leaves/:id`                  | A / M(team) / E(self) | Detail + approval timeline                  |
| 8.4  | PUT    | `/leaves/:id/manager-decision` | A / M(team, not self) | Step 1                                      |
| 8.5  | PUT    | `/leaves/:id/final-decision`   | A                     | Step 2                                      |
| 8.6  | POST   | `/leaves/:id/cancel`           | A/M/E                 | Cancel                                      |
| 8.7  | GET    | `/leaves/pending-approvals`    | A/M                   | Caller's queue                              |
| 8.8  | GET    | `/leaves/calendar`             | A / M(own dept)       | Department leave calendar                   |
| 8.9  | GET    | `/leaves/balance`              | A/M/E                 | Own balances (`?employeeId=` for A/M)       |
| 8.10 | POST   | `/leaves/balance/adjust`       | A                     | Grant / correct balance                     |
| 8.11 | GET    | `/leaves/preview-days`         | A/M/E                 | Server-computed day count before submitting |
| 8.12 | GET    | `/leaves/export`               | A/M                   | CSV/XLSX                                    |

**8.1 Request**

```json
{
  "leaveTypeId": "65f…",
  "fromDate": "2026-12-01",
  "toDate": "2026-12-03",
  "reason": "Family function out of station.",
  "documentFileId": null
}
```

**8.1 Response 201**

```json
{
  "success": true,
  "data": {
    "id": "65f…",
    "applicationNo": "LV-2026-000042",
    "status": "PENDING_MANAGER",
    "totalDays": 3,
    "fromDate": "2026-12-01",
    "toDate": "2026-12-03",
    "excludedDates": [],
    "balanceReserved": 3,
    "approvalSteps": [
      {
        "step": 0,
        "approverRole": "MANAGER",
        "approver": { "id": "65f…", "name": "Priya Nair" },
        "decision": "PENDING",
        "assignedAt": "…"
      },
      {
        "step": 1,
        "approverRole": "ADMIN",
        "approver": null,
        "decision": "PENDING"
      }
    ],
    "balanceAfter": { "allocated": 12, "used": 4, "pending": 3, "available": 5 }
  }
}
```

Errors: `409 OVERLAPPING_LEAVE`, `422 INSUFFICIENT_BALANCE`, `422 NO_WORKING_DAYS`,
`422 MAX_DAYS_EXCEEDED`, `422 DOCUMENT_REQUIRED`, `422 VALIDATION_ERROR`.

**8.4 Request:** `{ "decision": "APPROVED", "comment": "Approved, ensure handover." }`
**8.4 Response 200**

```json
{
  "success": true,
  "data": {
    "id": "65f…",
    "status": "PENDING_ADMIN",
    "currentStep": 1,
    "nextApprover": { "id": "65f…", "name": "Aarav Sharma", "role": "ADMIN" }
  }
}
```

Errors: `403 SELF_APPROVAL_FORBIDDEN`, `409 INVALID_STATE_TRANSITION`, `403 OUT_OF_SCOPE`.

**8.5 Request:** `{ "decision": "APPROVED", "comment": "Final approval." }`
**8.5 Response 200**

```json
{
  "success": true,
  "data": {
    "id": "65f…",
    "status": "APPROVED",
    "approvedDays": 3,
    "deductedFrom": "pending",
    "balance": { "allocated": 12, "used": 7, "pending": 0, "available": 5 },
    "attendanceUpdatedDates": ["2026-12-01", "2026-12-02", "2026-12-03"],
    "rosterConflicts": []
  }
}
```

**8.8 Query:** `?departmentId=&from=2026-12-01&to=2026-12-31`
**8.8 Response 200**

```json
{
  "success": true,
  "data": {
    "days": [
      {
        "date": "2026-12-01",
        "onLeave": [
          {
            "employeeId": "65f…",
            "name": "Meera Iyer",
            "leaveTypeCode": "CL",
            "status": "APPROVED",
            "isHalfDay": false
          }
        ],
        "shortages": [{ "shiftCode": "A", "required": 3, "available": 2 }]
      }
    ]
  }
}
```

**8.10 Request:** `{ "employeeId": "65f…", "leaveTypeId": "65f…", "year": 2026,
  "amount": 2, "reason": "Comp-off adjustment approved by HR." }` → `200` + audit `LEAVE_BALANCE_ADJUSTED`.

**8.11 Query:** `?leaveTypeId=&fromDate=&toDate=` → `{ totalDays: 3, excludedDates: [...], days: [...] }`
(used to show the count in the apply form **before** submission; server recomputes again on submit).

---

## 9. Leave types — `/leave-types`

| #   | Method | Path                      | Role  |
| --- | ------ | ------------------------- | ----- |
| 9.1 | GET    | `/leave-types`            | A/M/E |
| 9.2 | GET    | `/leave-types/:id`        | A/M/E |
| 9.3 | POST   | `/leave-types`            | A     |
| 9.4 | PATCH  | `/leave-types/:id`        | A     |
| 9.5 | PATCH  | `/leave-types/:id/status` | A     |

Request body mirrors `leavetypes` fields in
[04-database-design §14](./04-database-design.md#14-leavetypes). `code` is immutable after creation.

---

## 10. Holidays — `/holidays`

| #    | Method | Path            | Role                           |
| ---- | ------ | --------------- | ------------------------------ |
| 10.1 | GET    | `/holidays`     | A/M/E (`?year=&departmentId=`) |
| 10.2 | POST   | `/holidays`     | A                              |
| 10.3 | PATCH  | `/holidays/:id` | A                              |
| 10.4 | DELETE | `/holidays/:id` | A (soft delete)                |

**10.2 Request:** `{ "name": "Diwali", "date": "2026-11-08", "type": "PUBLIC",
  "departmentId": null, "isPaid": true }` → `409 DUPLICATE_HOLIDAY` on conflict.

---

## 11. Notifications — `/notifications`

| #    | Method | Path                          | Role  | Purpose                                 |
| ---- | ------ | ----------------------------- | ----- | --------------------------------------- |
| 11.1 | GET    | `/notifications`              | A/M/E | Own inbox (`?unread=true&page=&limit=`) |
| 11.2 | GET    | `/notifications/unread-count` | A/M/E | Bell badge                              |
| 11.3 | PATCH  | `/notifications/:id/read`     | A/M/E | Mark one read                           |
| 11.4 | PATCH  | `/notifications/read-all`     | A/M/E | Mark all read                           |

**11.1 Response 200**

```json
{
  "success": true,
  "data": [
    {
      "id": "65f…",
      "type": "LEAVE_APPROVED",
      "priority": "NORMAL",
      "title": "Leave approved",
      "body": "Your casual leave for 1–3 Dec 2026 is approved.",
      "entityType": "LEAVE",
      "entityId": "65f…",
      "actionUrl": "/me/leave/65f…",
      "readAt": null,
      "createdAt": "2026-11-20T06:41:00.000Z"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 34, "unread": 5 }
}
```

---

## 12. Reports — `/reports`

| #     | Method | Path                               | Role | Filters                                   |
| ----- | ------ | ---------------------------------- | ---- | ----------------------------------------- |
| 12.1  | GET    | `/reports/attendance/daily`        | A/M  | `date, departmentId, employeeId, status`  |
| 12.2  | GET    | `/reports/attendance/weekly`       | A/M  | `weekStart, departmentId, employeeId`     |
| 12.3  | GET    | `/reports/attendance/monthly`      | A/M  | `month=YYYY-MM, departmentId, employeeId` |
| 12.4  | GET    | `/reports/attendance/department`   | A    | `from, to`                                |
| 12.5  | GET    | `/reports/attendance/employee/:id` | A/M  | `from, to`                                |
| 12.6  | GET    | `/reports/staffing/shift-wise`     | A/M  | `from, to, departmentId, shiftId`         |
| 12.7  | GET    | `/reports/attendance/late`         | A/M  | `from, to, departmentId, minMinutes`      |
| 12.8  | GET    | `/reports/attendance/overtime`     | A    | `from, to, departmentId, approved`        |
| 12.9  | GET    | `/reports/leave/utilization`       | A    | `year, departmentId, leaveTypeId`         |
| 12.10 | GET    | `/reports/leave/approval-history`  | A/M  | `from, to, status, departmentId`          |
| 12.11 | GET    | `/reports/roster/weekly`           | A/M  | `weekStart, departmentId`                 |

Every report accepts `&format=json|csv|xlsx` (default `json`), `&page=&limit=` for JSON, and returns
the export stream for `csv`/`xlsx`. All apply the caller's scope (`RPT-04`).

**12.3 Response 200 (json)**

```json
{
  "success": true,
  "data": {
    "month": "2026-11",
    "rows": [
      {
        "employeeId": "65f…",
        "employeeCode": "EMP-0012",
        "name": "Arjun Rao",
        "department": "IT",
        "present": 18,
        "late": 3,
        "absent": 2,
        "halfDay": 1,
        "leave": 2,
        "weeklyOff": 8,
        "holiday": 1,
        "workedHours": 144.0,
        "overtimeHours": 4.0
      }
    ],
    "totals": { "workedHours": 3456.0, "overtimeHours": 96.0, "absentDays": 48 }
  },
  "meta": { "page": 1, "limit": 50, "total": 24 }
}
```

---

## 13. Dashboards — `/dashboard`

| #    | Method | Path                  | Role | Purpose                                    |
| ---- | ------ | --------------------- | ---- | ------------------------------------------ |
| 13.1 | GET    | `/dashboard/admin`    | A    | All admin cards + charts (`?date=`)        |
| 13.2 | GET    | `/dashboard/manager`  | M    | Team cards + roster (`?date=&employeeId=`) |
| 13.3 | GET    | `/dashboard/employee` | E    | Personal dashboard payload                 |

**13.1 Response 200**

```json
{
  "success": true,
  "data": {
    "cards": {
      "totalEmployees": 124,
      "activeEmployees": 118,
      "presentToday": 96,
      "absentToday": 4,
      "onLeaveToday": 7,
      "pendingLeaveApprovals": 5,
      "upcomingShiftChanges": 3
    },
    "shiftHeadcount": [
      { "code": "A", "name": "Morning", "count": 40 },
      { "code": "B", "name": "Evening", "count": 34 },
      { "code": "C", "name": "Night", "count": 22 }
    ],
    "departmentDistribution": [
      { "department": "IT", "count": 38 },
      { "department": "HR", "count": 12 }
    ],
    "attendanceTrend": [
      { "date": "2026-11-11", "present": 94, "late": 6, "absent": 3 }
    ],
    "weeklyRosterOverview": [
      {
        "department": "IT",
        "published": true,
        "weekStart": "2026-11-23",
        "errors": 0,
        "warnings": 2
      }
    ],
    "pendingApprovals": [
      {
        "type": "LEAVE",
        "id": "65f…",
        "employee": "Meera Iyer",
        "summary": "CL · 1–3 Dec · 3 days",
        "waitingSince": "…"
      }
    ],
    "recentActivity": [
      {
        "action": "ROSTER_PUBLISHED",
        "actor": "Aarav Sharma",
        "message": "Published IT roster for 2026-W48",
        "at": "…"
      }
    ]
  }
}
```

**13.3 Response 200**

```json
{
  "success": true,
  "data": {
    "employee": {
      "name": "Meera Iyer",
      "employeeCode": "EMP-0025",
      "department": "IT",
      "reportingManager": "Priya Nair",
      "designation": "Software Engineer"
    },
    "today": {
      "workDate": "2026-11-24",
      "status": "PRESENT",
      "shiftCode": "A",
      "shiftName": "Morning",
      "startTime": "06:00",
      "endTime": "14:00",
      "firstInAt": "2026-11-24T00:31:00.000Z",
      "lastOutAt": null,
      "workedMinutes": 0,
      "hasOpenSession": true,
      "canPunchIn": false,
      "canPunchOut": true
    },
    "week": [
      { "date": "2026-11-23", "type": "SHIFT", "shiftCode": "A" },
      { "date": "2026-11-28", "type": "OFF" }
    ],
    "leaveBalances": [
      {
        "leaveType": "Casual Leave",
        "code": "CL",
        "allocated": 12,
        "used": 4,
        "pending": 0,
        "available": 8
      }
    ],
    "pendingApplications": [
      {
        "id": "65f…",
        "leaveType": "Sick Leave",
        "fromDate": "2026-11-30",
        "toDate": "2026-12-01",
        "status": "PENDING_MANAGER",
        "totalDays": 2
      }
    ],
    "recentAttendance": [
      { "workDate": "2026-11-22", "status": "PRESENT", "workedMinutes": 468 }
    ],
    "unreadNotifications": 5
  }
}
```

---

## 14. Audit logs — `/audit-logs`

| #    | Method | Path              | Role            | Purpose                                             |
| ---- | ------ | ----------------- | --------------- | --------------------------------------------------- |
| 14.1 | GET    | `/audit-logs`     | A / M(own dept) | `?actorId=&entityType=&entityId=&action=&from=&to=` |
| 14.2 | GET    | `/audit-logs/:id` | A               | Detail with before/after diff                       |

Read-only by design — **no** POST/PATCH/DELETE routes exist.

---

## 15. System — `/system`

| #    | Method | Path                           | Role | Purpose                                           |
| ---- | ------ | ------------------------------ | ---- | ------------------------------------------------- |
| 15.1 | GET    | `/settings`                    | A    | Org settings                                      |
| 15.2 | PATCH  | `/settings`                    | A    | Update (audited)                                  |
| 15.3 | GET    | `/system/jobs`                 | A    | Cron job states                                   |
| 15.4 | POST   | `/system/jobs/:id/run`         | A    | Manual trigger (dev/ops)                          |
| 15.5 | POST   | `/system/attendance/recompute` | A    | Rebuild attendance for a date range (repair tool) |
| 15.6 | GET    | `/health`                      | –    | Liveness                                          |
| 15.7 | GET    | `/health/ready`                | –    | Readiness                                         |

**15.5 Request:** `{ "from": "2026-11-01", "to": "2026-11-30", "departmentId": null }`
→ `{ queued: 2140 }`. Runs the idempotent projector from [06-LLD §7.3](./06-lld-modules.md#73-recomputeattendance-now--idempotent-projector).

---

## 16. Uploads — `/uploads`

| #    | Method | Path           | Role      | Purpose                                                      |
| ---- | ------ | -------------- | --------- | ------------------------------------------------------------ | ------- |
| 16.1 | POST   | `/uploads`     | A/M/E     | `multipart/form-data` field `file`, `?purpose=leave-document | avatar` |
| 16.2 | GET    | `/uploads/:id` | A / owner | Authorised download (streams file)                           |

**16.1 Response 201:** `{ "fileId": "65f…", "originalName": "medical.pdf", "size": 182734, "mimeType": "application/pdf" }`
Validation: MIME whitelist + magic bytes, ≤ 5 MB → `413 PAYLOAD_TOO_LARGE` / `415 UNSUPPORTED_MEDIA_TYPE`.

---

## 17. Socket.IO contract

**Connection:** `io(API_URL, { auth: { token: accessToken }, transports: ['websocket'] })`
**Server → client events** (payloads are minimal; the client refetches if it needs more):

| Event                       | Room                  | Payload                                                     |
| --------------------------- | --------------------- | ----------------------------------------------------------- |
| `notification:new`          | `user:{id}`           | `{ id, type, title, body, actionUrl, priority, createdAt }` |
| `notification:unread-count` | `user:{id}`           | `{ count }`                                                 |
| `roster:published`          | `dept:{departmentId}` | `{ rosterId, weekStart, version }`                          |
| `roster:changed`            | `dept:{departmentId}` | `{ rosterId, weekStart, version, changedCount }`            |
| `attendance:changed`        | `dept:{departmentId}` | `{ employeeId, workDate, status }`                          |
| `leave:updated`             | `dept:{departmentId}` | `{ applicationId, employeeId, status }`                     |
| `session:revoked`           | `user:{id}`           | `{}`                                                        |

**Client → server:** none required in v1 (no client-emitted domain events). `ping`/`pong` handled by
Socket.IO.

---

## 18. Endpoint inventory

| Module            | Endpoints |
| ----------------- | --------- |
| Auth              | 6         |
| Departments       | 7         |
| Employees         | 10        |
| Shifts            | 6         |
| Rosters           | 15        |
| Attendance        | 10        |
| Corrections       | 5         |
| Leave             | 12        |
| Leave types       | 5         |
| Holidays          | 4         |
| Notifications     | 4         |
| Reports           | 11        |
| Dashboards        | 3         |
| Audit logs        | 2         |
| System/settings   | 7         |
| Uploads           | 2         |
| **Total REST**    | **109**   |
| **Socket events** | **7**     |

---

## 19. Common conventions

| Concern        | Convention                                                                      |
| -------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Pagination     | `?page=1&limit=20` (`limit` max 100) → `meta: {page, limit, total, totalPages}` |
| Sorting        | `?sort=field:asc                                                                | desc` (whitelisted fields per endpoint)                                     |
| Search         | `?search=` (text index or prefix match; never unbounded regex)                  |
| Date filters   | `?from=YYYY-MM-DD&to=YYYY-MM-DD` inclusive, in `ORG_TIMEZONE`                   |
| Partial update | `PATCH` with only changed fields; unknown fields stripped                       |
| Idempotency    | `POST /attendance/punch-in                                                      | out`are guarded by state, not headers; all others are safe to retry on`409` |
| Concurrency    | `version` in the body for roster mutations → `409 STALE_ROSTER`                 |
| Export         | `?format=csv                                                                    | xlsx`returns a stream with`Content-Disposition: attachment`                 |
| Error body     | `{ success: false, error: { code, message, details? }, requestId }`             |
| Correlation    | `X-Request-Id` echoed in the response and written to `auditlogs.requestId`      |
