# 06 — Low-Level Design (LLD)

Module-by-module internals: service contracts, guard clauses, algorithms and pseudocode. Everything here
is implementable directly. If a behaviour is ambiguous, the pseudocode below is normative.

**Conventions used in this document**

- `actor` = `{ userId, role, employeeId, departmentId, scope }` (from `authenticate`).
- Every service function signature is `async fn(actor, dto, ctx?)`. `ctx` carries `{ requestId, ip, userAgent }`.
- All writes that touch > 1 document run in a `session.withTransaction`.
- `time.js` is the **only** module allowed to construct or interpret dates.

---

## 1. `utils/time.js` — the timezone kernel

This module is the single point of timezone truth (`ADR-04`, `NFR-T1..T4`). It must have 100 % unit
test coverage before any attendance code is written.

```js
// Contract
nowUtc()                       -> Date                       // server clock, UTC
todayString(tz)                -> 'YYYY-MM-DD'               // local date in tz
toWorkDate(instant, tz)        -> 'YYYY-MM-DD'               // local calendar date of an instant
localDateTime(dateStr, hhmm, tz) -> Date                     // {YYYY-MM-DD} + 'HH:mm' in tz -> UTC instant
startOfLocalDay(dateStr, tz)   -> Date
addDays(dateStr, n)            -> 'YYYY-MM-DD'               // pure string arithmetic, DST-safe
diffDays(fromStr, toStr)       -> number
dayOfWeek(dateStr)             -> 0..6                       // 0 = Sunday
mondayOf(instantOrDateStr, tz) -> 'YYYY-MM-DD'               // ISO week start
isoWeekLabel(dateStr)          -> '2026-W48'
minutesBetween(a, b)           -> number
formatLocal(instant, tz, fmt)  -> string                     // UI/export formatting
```

**Rules**

1. Never use `new Date('YYYY-MM-DD')` for business logic — it is parsed as UTC midnight and shifts by
   timezone. Use `localDateTime()`.
2. `HH:mm` values from `shifts` are **local wall-clock times** in `ORG_TIMEZONE`.
3. DST: `localDateTime` must resolve to the actual instant; if a wall-clock time does not exist (spring
   forward), use the first valid instant after the gap; if ambiguous (fall back), use the first
   occurrence. `Asia/Kolkata` has no DST, but the kernel must still be correct.

### 1.1 Resolving a shift instance

```js
/**
 * Resolve the absolute instants of a shift for a given work date.
 * crossesMidnight is derived, never trusted (SFT-04).
 */
function resolveShiftInstance(shift, workDate, tz) {
  const startAt = localDateTime(workDate, shift.startTime, tz);
  let endAt = localDateTime(workDate, shift.endTime, tz);
  if (endAt <= startAt)
    endAt = localDateTime(addDays(workDate, 1), shift.endTime, tz);
  return {
    startAt,
    endAt,
    crossesMidnight: endAt > localDateTime(addDays(workDate, 1), "00:00", tz),
  };
}
```

**Worked example (Shift C, 22:00 → 06:00), `2026-11-24` in `Asia/Kolkata` (UTC+5:30):**
`startAt = 2026-11-24T16:30:00Z`, `endAt = 2026-11-25T00:30:00Z`. Work date stays `2026-11-24`.
A punch-out at `2026-11-25T00:35:00Z` (= 06:05 local on the 25th) belongs to work date `2026-11-24`.

---

## 2. `utils/errors.js`

```js
class AppError extends Error { constructor(code, message, status = 400, details) {...} }
class ValidationError  extends AppError { /* 422 VALIDATION_ERROR, details = zod issues */ }
class AuthError        extends AppError { /* 401 */ }
class ForbiddenError   extends AppError { /* 403 */ }
class NotFoundError    extends AppError { /* 404 */ }
class ConflictError    extends AppError { /* 409 */ }
class BusinessRuleError extends AppError { /* 422, code + details */ }
class RateLimitError   extends AppError { /* 429 */ }
```

`errorHandler` is the **only** place that maps errors to HTTP. It:

1. Logs `{ requestId, userId, code, status, stack }` at `error` (5xx) or `warn` (4xx).
2. Maps `MongoServerError 11000` → `409 DUPLICATE_KEY` with the field from `keyPattern`.
3. Maps Mongoose `ValidationError` → `422 VALIDATION_ERROR`.
4. Never returns `err.message` for 5xx.

---

## 3. Auth module

### 3.1 `authService.login({ email, password }, ctx)`

```
user = User.findOne({ email }).select('+passwordHash')
if (!user || !user.isActive) throw AuthError('INVALID_CREDENTIALS')
if (user.lockedUntil > now) throw RateLimitError('ACCOUNT_LOCKED')
if (!bcrypt.compare(password, user.passwordHash)) {
   user.failedLoginCount++
   if (user.failedLoginCount >= 5) user.lockedUntil = now + 15m
   await user.save()
   audit('USER_LOGIN_FAILED', { email, ip })
   throw AuthError('INVALID_CREDENTIALS')     // identical message: no enumeration
}
user.failedLoginCount = 0; user.lockedUntil = null; user.lastLoginAt = now; await user.save()
{ accessToken, refresh } = issueTokens(user)
audit('USER_LOGIN', user)
return { accessToken, refresh, user: publicUser(user) }
```

### 3.2 `issueTokens(user)` and rotation

```
accessToken = jwt.sign(
  { sub: user._id, role: user.role, employeeId: user.employee,
    departmentId: user.department, ver: user.tokenVersion },
  secret, { expiresIn: '15m', issuer: 'wms', audience: 'wms-client' })

raw = crypto.randomBytes(32).toString('base64url')       // opaque, 256-bit
await RefreshToken.create({ user, familyId, tokenHash: sha256(raw), expiresAt: now+7d, ip, ua })
return { accessToken, refresh: raw }
```

```
refresh(rawCookie):
  if (!rawCookie) throw AuthError('UNAUTHENTICATED')
  doc = RefreshToken.findOne({ tokenHash: sha256(raw) })
  if (!doc) throw AuthError('INVALID_REFRESH')
  if (doc.revokedAt) {                                  // reuse of a rotated token
     await RefreshToken.updateMany({ familyId: doc.familyId }, { revokedAt: now, revokedReason: 'REUSE_DETECTED' })
     audit('TOKEN_REUSE_DETECTED', { userId: doc.user, ip })
     emit('session:revoked', doc.user)
     throw AuthError('TOKEN_REUSE_DETECTED')
  }
  if (doc.expiresAt < now) throw AuthError('INVALID_REFRESH')
  user = User.findById(doc.user)
  if (!user || !user.isActive) throw AuthError('ACCOUNT_DISABLED')
  next = await issueTokens(user, { familyId: doc.familyId })
  doc.rotatedAt = now; doc.revokedAt = now; doc.revokedReason='ROTATED'; doc.replacedBy = nextId; await doc.save()
  return next
```

**`authenticate` middleware** additionally verifies `payload.ver === user.tokenVersion`; mismatch →
`401`. This is what makes role changes and deactivation instantaneous (`NFR` / `§7`).

---

## 4. Employee module

### 4.1 `employeeService.create(actor, dto, ctx)`

```
requireRole('ADMIN')
dept = Department.findOne({_id: dto.department, status:'ACTIVE', isDeleted:false}) or 422
if (dto.reportingManager) {
   mgr = Employee.findOne({_id: dto.reportingManager, status:'ACTIVE', isDeleted:false}) or 422
   if (mgr.role === 'EMPLOYEE') throw 422 REPORTING_MANAGER_ROLE
}
dup = Employee.exists({ email: dto.email }) → 409 DUPLICATE_EMAIL
code = await counters.next('employeeCode')  →  `EMP-${pad(code,4)}`
session.withTransaction(async () => {
   emp = await Employee.create({ ...dto, employeeCode: code, status:'ACTIVE' })
   usr = await User.create({ email, passwordHash: bcrypt(tempPassword,12), role: dto.role,
                             employee: emp._id, department: dto.department, mustChangePassword:true })
   types = await LeaveType.find({ status:'ACTIVE', balanceTracked:true })
   await LeaveBalance.insertMany(types.map(t => ({
       employee: emp._id, leaveType: t._id, year: currentYear(),
       allocated: t.annualAllocation, carriedForward: 0, used: 0, pending: 0 })))
   await audit('EMPLOYEE_CREATED', { entity:'EMPLOYEE', entityId: emp._id, after: redact(emp) }, ctx)
})
emit('employee:created', emp)
return { employee: emp, tempPassword }   // temp password returned exactly once
```

### 4.2 Cycle detection

```
function assertNoReportingCycle(employeeId, newManagerId) {
  let cursor = newManagerId, depth = 0
  while (cursor) {
    if (String(cursor) === String(employeeId)) throw 422 CIRCULAR_REPORTING
    if (++depth > 20) throw 422 REPORTING_CHAIN_TOO_DEEP
    cursor = (await Employee.findById(cursor).select('reportingManager'))?.reportingManager
  }
}
```

### 4.3 `employeeService.deactivate(actor, id, ctx)`

```
requireRole('ADMIN'); assertNotSelf(actor, id)          // admin cannot deactivate self
transaction:
  emp.status='INACTIVE'; emp.exitDate=now; save
  User.updateOne({employee: emp._id}, {isActive:false, tokenVersion: { $inc: 1 }})
  RefreshToken.updateMany({user: userId}, {revokedAt: now, revokedReason:'DEACTIVATED'})
  // do NOT delete roster entries; flag them instead
  RosterEntry.updateMany({employee: emp._id, date: {$gte: today}}, {$set: {'conflicts': [...]}})
  audit('EMPLOYEE_DEACTIVATED')
emit('session:revoked', userId)
```

---

## 5. Shift module

### 5.1 Derived fields

```
grossMinutes = endAt - startAt (using resolveShiftInstance with a reference date) / 60000
paidMinutes  = grossMinutes - breakMinutes
crossesMidnight = endAt > startOfNextLocalDay
validate: endTime !== startTime; minStaffing <= maxStaffing when maxStaffing > 0
```

### 5.2 Deactivation guard (`SFT-06`)

```
openRoster = Roster.exists({ status: {$in:['DRAFT','PUBLISHED']}, weekEndDate: {$gte: today} })
                          with a rosterentry referencing this shift
if (openRoster) throw 409 SHIFT_IN_USE
```

---

## 6. Attendance status derivation

This is the normative algorithm for `ATT-10` / `ATT-11` / `ATT-12`. It is a **single pure function**
`deriveStatus(ctx)` used by punch, corrections, leave backfill, and the scheduler. It must be tested
against a truth table.

```js
/**
 * @param {Object} ctx
 *  ctx.workDate            'YYYY-MM-DD'
 *  ctx.sessions            [{inAt, outAt, closed}]
 *  ctx.shift               resolved shift instance | null
 *  ctx.scheduledPaidMin    number (0 when no shift)
 *  ctx.isHoliday           boolean
 *  ctx.isWeeklyOff         boolean
 *  ctx.leave               {id} | null            (approved only)
 *  ctx.openCorrection      boolean
 *  ctx.now                 Date (server)
 *  ctx.settings            { graceMinutes is inside shift, autoAbsentOffsetMinutes, halfDayThresholdPercent }
 * @returns {status, lateMinutes, earlyMinutes, workedMinutes, overtimeMinutes, halfDay}
 */
function deriveStatus(ctx) {
  const worked = sumSessions(ctx.sessions); // Σ(out-in) for closed sessions, ignoring breaks
  const lateMin =
    ctx.shift &&
    ctx.sessions.length &&
    ctx.sessions[0].inAt > addMin(ctx.shift.startAt, shift.graceMinutes)
      ? minutesBetween(
          addMin(ctx.shift.startAt, shift.graceMinutes),
          ctx.sessions[0].inAt,
        )
      : 0;
  const earlyMin =
    ctx.shift && allClosed(ctx.sessions) && lastOut(ctx) < ctx.shift.endAt
      ? minutesBetween(lastOut(ctx), ctx.shift.endAt)
      : 0;
  const overtime = ctx.shift ? max(0, worked - ctx.scheduledPaidMin) : 0;

  // 1. HOLIDAY beats everything
  if (ctx.isHoliday) return { status: "HOLIDAY", worked, overtime };
  // 2. LEAVE
  if (ctx.leave) return { status: "LEAVE", worked: 0, overtime: 0 };
  // 3. WEEKLY OFF (unless the employee actually worked — then it is overtime on an off-day)
  if (ctx.isWeeklyOff) {
    if (ctx.sessions.length)
      return {
        status: "PRESENT",
        worked,
        overtime: worked,
        isWeeklyOffWorked: true,
      };
    return { status: "WEEKLY_OFF", worked: 0, overtime: 0 };
  }
  // 4. OPEN CORRECTION
  if (ctx.openCorrection)
    return { status: "PENDING_CORRECTION", worked, overtime };
  // 5. NO SESSION AT ALL
  if (ctx.sessions.length === 0) {
    if (!ctx.shift) return { status: "ABSENT" }; // no expected shift -> nothing to wait for
    const absentAt = addMin(
      ctx.shift.startAt,
      shift.graceMinutes + ctx.settings.autoAbsentOffsetMinutes,
    );
    return { status: ctx.now < absentAt ? "NOT_STARTED" : "ABSENT", worked: 0 };
  }
  // 6. HALF DAY
  const halfDay =
    ctx.scheduledPaidMin > 0 &&
    worked <
      (ctx.settings.halfDayThresholdPercent / 100) * ctx.scheduledPaidMin;
  const base = lateMin > 0 ? "LATE" : "PRESENT";
  return {
    status: halfDay ? "HALF_DAY" : base,
    lateMinutes: lateMin,
    earlyMinutes: earlyMin,
    worked,
    overtime,
    halfDay,
  };
}
```

**Truth table (must be a parameterised test)**

| #   | Holiday | Leave | Weekly off | Sessions             | Now vs shift                | Expected                           |
| --- | ------- | ----- | ---------- | -------------------- | --------------------------- | ---------------------------------- |
| 1   | ✔       | –     | –          | 0                    | any                         | `HOLIDAY`                          |
| 2   | –       | ✔     | –          | 0                    | any                         | `LEAVE`                            |
| 3   | –       | –     | ✔          | 0                    | any                         | `WEEKLY_OFF`                       |
| 4   | –       | –     | ✔          | 1 closed             | any                         | `PRESENT` + overtime = all worked  |
| 5   | –       | –     | –          | 0                    | before `start+grace+offset` | `NOT_STARTED` (**never** `ABSENT`) |
| 6   | –       | –     | –          | 0                    | after `start+grace+offset`  | `ABSENT`                           |
| 7   | –       | –     | –          | 1 closed, in ≤ grace | –                           | `PRESENT`                          |
| 8   | –       | –     | –          | 1 closed, in > grace | –                           | `LATE`                             |
| 9   | –       | –     | –          | worked < 50 %        | –                           | `HALF_DAY`                         |
| 10  | –       | –     | –          | open correction      | –                           | `PENDING_CORRECTION`               |
| 11  | –       | –     | –          | 1 open session       | –                           | `PRESENT` (still working)          |
| 12  | –       | –     | –          | no shift assigned    | after nothing               | `ABSENT` only via daily roll-up    |

**Precedence is order-dependent and this exact order is the specification**:
`HOLIDAY → LEAVE → WEEKLY_OFF → PENDING_CORRECTION → (ABSENT | NOT_STARTED) → LATE/PRESENT → HALF_DAY` override.

> Note on row 5: `NOT_STARTED` is not one of the 9 spec statuses. It is an **internal** state that the
> API maps to `ABSENT` for display **only after** the absence threshold passes, and to `Upcoming` before.
> It is never persisted as `ABSENT` prematurely (spec §6 requirement).

---

## 7. Punch operations

### 7.1 `attendanceService.punchIn(actor, ctx)`

```
emp = Employee.findById(actor.employeeId)                          // scope: self only
if (!emp || emp.status !== 'ACTIVE') throw 403 ACCOUNT_DISABLED

// 1. what is expected today?
{ entry, shiftInstance, shiftSource } = resolveExpectedShift(emp, todayString(tz), tz)
//   entry = RosterEntry for (employee, today) in a PUBLISHED roster
//   fallback = emp.defaultShift
//   if entry.type === 'OFF' -> throw 409 WEEKLY_OFF_TODAY
//   if entry.type === 'HOLIDAY' or holiday exists -> throw 409 HOLIDAY_TODAY
//   if approved leave covers today -> throw 409 ON_LEAVE_TODAY
//   if no shift -> allow punch without schedule (records PRESENT, no late calc)

// 2. window
from = shiftInstance.startAt - punchWindowBeforeMinutes
to   = shiftInstance.endAt
if (now < from || now > to) throw 409 OUTSIDE_PUNCH_WINDOW { allowedFrom: from, allowedTo: to }

// 3. duplicate guard
open = attendance.openSessionFor(emp._id)
if (open) throw 409 ALREADY_PUNCHED_IN { since: open.inAt }

// 4. write
transaction:
   att = upsert Attendance({employee, workDate: shiftWorkDate, ...snapshot})
   idx = att.sessions.length
   att.sessions.push({ inAt: now, outAt: null, closed: false, source: 'WEB' })
   await att.save()
   await AttendancePunch.append({ employee, attendance: att._id, workDate, type:'IN', at: now,
                                  source:'WEB', sessionIndex: idx, ip, ua })
   status = deriveStatus(buildCtx(att, now))
   att.status = status.status; att.firstInAt = now; att.computedAt = now; await att.save()
   audit('ATTENDANCE_PUNCH_IN', { entity:'ATTENDANCE', entityId: att._id })
return att
```

### 7.2 `attendanceService.punchOut(actor, ctx)`

```
att = Attendance.findOpenSession(actor.employeeId)     // spans work dates
if (!att) throw 409 NO_OPEN_SESSION
session = last open session
ageHours = minutesBetween(session.inAt, now) / 60
if (ageHours > settings.maxSessionHours) {
   session.outAt = addHours(session.inAt, settings.maxSessionHours)
   session.closed = true; session.autoClosed = true
   punch.append({ type:'OUT', at: session.outAt, source:'SYSTEM', reason:'MAX_SESSION_EXCEEDED' })
   recompute(att); audit('ATTENDANCE_AUTO_CLOSED')
   emit('notification', AUTO_SESSION_CLOSED)
   throw 409 SESSION_AUTO_CLOSED        // the employee must request a correction
}
if (now > att.shiftInstance.endAt + punchWindowAfterMinutes) throw 409 OUTSIDE_PUNCH_WINDOW
session.outAt = now; session.closed = true
punch.append({ type:'OUT', at: now, source:'WEB', sessionIndex: sessionIndex })
recompute(att, now)                      // uses deriveStatus
audit('ATTENDANCE_PUNCH_OUT')
return att
```

### 7.3 `recompute(attendance, now)` — idempotent projector

```
ctx = buildCtx(attendance, now)          // reads roster entry, leave, holiday, weekly off, open correction
d   = deriveStatus(ctx)
attendance.workedMinutes     = d.worked
attendance.lateMinutes       = d.lateMinutes ?? 0
attendance.earlyMinutes      = d.earlyMinutes ?? 0
attendance.overtimeMinutes   = d.overtimeMinutes ?? 0
attendance.firstInAt         = earliest closed session in
attendance.lastOutAt         = latest closed session out
attendance.status            = d.status
attendance.computedAt        = now
save (upsert on {employee, workDate})
if (statusChanged) emit('attendance:changed', { employeeId, workDate, status })
```

**Idempotency guarantee:** running `recompute` twice with the same inputs produces identical output.
This is what allows corrections, leave approval and the scheduler to all call it safely.

---

## 8. Roster module

### 8.1 Week model

A roster covers `[weekStart, weekStart+6]` where `weekStart` is a Monday in `ORG_TIMEZONE`.
`weekStart` is stored as a **string** plus a UTC-midnight `Date` for range queries.

### 8.2 `rosterService.setCell(actor, rosterId, {employeeId, date, type, shiftId}, ctx)`

```
requirePermission('roster.update')
roster = loadOr404(rosterId)
if (roster.status === 'ARCHIVED') throw 409 ROSTER_ARCHIVED
if (dto.version !== roster.version) throw 409 STALE_ROSTER          // ADR-14
if (date outside [weekStart, weekEnd]) throw 422 DATE_OUTSIDE_WEEK
emp = Employee.findOne({_id: employeeId, department: roster.department, status:'ACTIVE'}) or 422

if (type === 'SHIFT') {
   shift = Shift.findOne({_id: shiftId, status:'ACTIVE'}) or 422
   inst  = resolveShiftInstance(shift, date, tz)
   // blocking checks against the SAME employee only
   neighbours = RosterEntry.find({ employee: emp._id, date: {$in:[addDays(date,-1), addDays(date,+1)]} })
   forEach others: if intersects(inst, other) -> ConflictError('SHIFT_OVERLAP')
                   if restHours(inst, other) < minRest -> ConflictError('INSUFFICIENT_REST')
   if approvedLeaveCovers(emp._id, date) -> ConflictError('EMPLOYEE_ON_LEAVE')
}
upsert RosterEntry({ roster, employee, date })  with { type, shift, startAt, endAt, paidMinutes }
roster.version += 1 ; if (wasPublished) roster.status = 'PUBLISHED' (new version created on publish)
audit('ROSTER_CELL_UPDATED', { before, after })
return { version: roster.version, warnings: computeStaffingWarnings(roster, date) }
```

### 8.3 `restHours(a, b)` — order-independent

```
[aStart, aEnd] / [bStart, bEnd] are absolute instants
if (intersects) return -1                       // overlap, not just insufficient rest
gap = aStart >= bEnd ? aStart - bEnd : bStart - aEnd
return gap / 3600000
```

### 8.4 Generator (`rosterService.generate`) — deterministic

```
INPUT: department, weekStart, strategy = 'BALANCED' | 'LEAST_ASSIGNED' | 'FIXED_PATTERN'
1. employees = active employees of dept (sorted by employeeCode for determinism)
2. holidays = holidays in week (global + dept)
3. leaves   = approved leaves overlapping week, grouped by employee
4. required = shifts with status ACTIVE, with minStaffing; totalRequiredPerDay = Σ minStaffing
5. for each date (Mon..Sun):
     a. mark HOLIDAY entries for every employee if holiday
     b. mark OFF for employees whose weeklyOffDays includes dayOfWeek
     c. mark OFF for employees on approved leave  -> actually type 'LEAVE' is not a roster type;
        leave dates are skipped entirely (no entry) and flagged as leave in the UI
     d. eligible = employees not holiday/off/leave
     e. distribute eligible across shifts in rounds:
          for round in 1..maxRounds:
             for shift in shifts sorted by (filled/minStaffing) asc:
                pick next eligible employee with the lowest assignmentCount
                skip if assigning creates overlap/rest violation for that employee
                assign, increment counters
                stop when shift reaches minStaffing
     f. employees left over -> assign to the shift with the most remaining capacity
        (maxStaffing), else OFF
6. persist all entries; status = DRAFT; generatedAt = now
7. return { entries, warnings: [underStaffed slots], stats }
```

**Determinism:** identical inputs must produce identical output (no `Math.random`, no unordered
iteration). This is a testable property and is required for Admin trust.

**Non-publication:** `generate` never sets `PUBLISHED` (`RST-09`).

### 8.5 `validateWeek(rosterId)` — the single validator

Runs the rule table in [03-workflows §3.2](./03-workflows.md#32-validation-rule-set-must-be-identical-in-generator-cell-update-and-publish).
Used by the `validate`, `generate`, `copy`, and `publish` endpoints so behaviour cannot drift.

### 8.6 Publish

```
validateWeek -> if errors.length throw 409 ROSTER_HAS_ERRORS { errors }
prev = RosterVersion.findLatest(roster)
snapshot = entries.map(strip)
diff = diffEntries(prev?.snapshot ?? [], snapshot)     // {added, removed, changed}
transaction:
   Roster.updateOne({_id, version: roster.version}, {$set:{status:'PUBLISHED', publishedBy, publishedAt:now}, $inc:{version:1}})
   RosterVersion.create({ roster, version: roster.version+1, snapshot, diff, checksum: sha256(canonical(snapshot)) })
   audit('ROSTER_PUBLISHED')
notify: ROSTER_PUBLISHED -> recipients = affectedEmployeeUserIds(snapshot)
        SHIFT_CHANGED    -> recipients = userIds(diff.changed ∪ diff.removed ∪ diff.added)
if (warnings.length) notify PARTIAL_STAFFING_WARNING -> admins
```

---

## 9. Leave module

### 9.1 `computeLeaveDays` (server-only; client value discarded)

```
function computeLeaveDays(fromStr, toStr, leaveType, empWeeklyOffs, holidays, rosterEntries) {
  days = []; excluded = []
  for (d = fromStr; d <= toStr; d = addDays(d,1)) {
     const isHol = holidays.has(d)
     const dow   = dayOfWeek(d)
     const offPattern = empWeeklyOffs.includes(dow)
     const rosterOff  = rosterEntries[d]?.type === 'OFF' || rosterEntries[d]?.type === 'HOLIDAY'
     if (leaveType.excludeHolidays && isHol)            { excluded.push(d); continue }
     if (leaveType.excludeWeeklyOffs && (offPattern || rosterOff)) { excluded.push(d); continue }
     days.push(d)
  }
  return { totalDays: days.length, days, excludedDates: excluded }
}
```

**Why roster offs count as weekly offs:** if the roster explicitly marks an employee `OFF` on a
Wednesday, that Wednesday is a non-working day and must not consume leave. This is the behaviour an HR
user expects, and it is the reason the roster is consulted here.

### 9.2 `applications.create`

```
1. type = LeaveType.findOne({_id, status:'ACTIVE'}) or 422
2. days = computeLeaveDays(...); if (days.totalDays === 0) throw 422 NO_WORKING_DAYS
3. if (type.maxDaysPerRequest && totalDays > maxDaysPerRequest) throw 422 MAX_DAYS_EXCEEDED
4. if (type.requiresDocument && (totalDays > type.requiresDocumentAfterDays) && !documentFileId)
      throw 422 DOCUMENT_REQUIRED
5. overlap = LeaveApplication.exists({
      employee, status: {$in: ['PENDING_MANAGER','PENDING_ADMIN','APPROVED']},
      fromDateObj: {$lte: toDate}, toDateObj: {$gte: fromDate} })
   if (overlap) throw 409 OVERLAPPING_LEAVE
6. balance = LeaveBalance.findOne({employee, leaveType, year}) if type.balanceTracked
   available = allocated + carriedForward + adjusted - used - pending
   if (type.balanceTracked && isPaid && available < totalDays)
        throw 422 INSUFFICIENT_BALANCE { requested, available }
7. approver = resolveStep1Approver(employee)
   // employee.reportingManager if active and != self, else first ADMIN (escalated: true)
8. steps = [ {step:0, approverRole:'MANAGER', approver, decision:'PENDING'},
             {step:1, approverRole:'ADMIN',  approver:null,    decision:'PENDING'} ]
9. transaction:
     balance.pending += totalDays (if tracked)
     app = LeaveApplication.create({ applicationNo, ..., status:'PENDING_MANAGER', currentStep:0,
                                     approvalSteps: steps, balanceReserved: totalDays })
     audit('LEAVE_SUBMITTED')
10. notify LEAVE_SUBMITTED -> [approver]
```

### 9.3 Decisions

```
decide(actor, appId, {decision, comment}, level) {
  app = loadOr404(appId)
  expected = level === 'MANAGER' ? 'PENDING_MANAGER' : 'PENDING_ADMIN'
  if (app.status !== expected) throw 409 INVALID_STATE_TRANSITION { current: app.status }
  if (level === 'MANAGER') {
      assertManagerOf(actor, app.employee); assertNotSelf(actor, app.employee)
  } else {
      requirePermission('leave.decideFinal')
  }
  stepIndex = app.currentStep
  step = app.approvalSteps[stepIndex]
  step.decision = decision; step.approver = actor.employeeId; step.comment = comment; step.decidedAt = now

  if (decision === 'REJECTED') {
      releaseBalance(app)                 // pending -= balanceReserved
      app.status = level === 'MANAGER' ? 'REJECTED_MANAGER' : 'REJECTED_ADMIN'
      audit(`LEAVE_${level}_REJECTED`)
  } else if (level === 'MANAGER') {
      app.status = 'PENDING_ADMIN'; app.currentStep = 1
      app.approvalSteps[1].approver = pickAdminForDepartment(app.department)  // round-robin / least-loaded
      audit('LEAVE_MANAGER_APPROVED')
  } else {
      commitBalance(app)                  // pending -= n, used += n
      app.status = 'APPROVED'; app.balanceCommittedAt = now
      backfillAttendance(app)             // upsert ATTENDANCE = LEAVE for each counted day
      raiseRosterConflicts(app)           // flag published roster entries; notify admins
      audit('LEAVE_APPROVED')
  }
  save inside transaction; emit notifications
}
```

### 9.4 `backfillAttendance(app)` — idempotent

```
for each d in countedDays(app) {
   att = upsert Attendance({employee, workDate:d}, {$setOnInsert:{ employee, workDate, sessions: [] }})
   if (att.isLocked) { warn('locked period, skipped'); continue }
   att.status = 'LEAVE'; att.leaveApplication = app._id; att.workedMinutes = 0
   att.originalValues ??= snapshot(att)         // first time only
   save
}
app.attendanceBackfilledAt = now                  // prevents double processing
```

`raiseRosterConflicts`: for each published roster entry on those dates, push
`{code:'EMPLOYEE_ON_LEAVE', severity:'error'}` to `conflicts`, mark the roster `stats.warnings++`, and
notify admins with `ROSTER_CONFLICT_FROM_LEAVE`. **The roster itself is not modified.**

---

## 10. Correction module

```
submit(actor, {workDate, type, requestedInAt, requestedOutAt, reason}) {
   requirePermission('attendance.correct.request')
   att = Attendance.findOne({employee: actor.employeeId, workDate}) or 404
   open = AttendanceCorrection.exists({employee, workDate, status:'PENDING_MANAGER'})
   if (open) throw 409 DUPLICATE_CORRECTION
   validate requested times are not in the future (now + 5min tolerance)
   cr = create({ ..., originalValues: snapshot(att), status:'PENDING_MANAGER' })
   att.hasCorrection = true; att.status = 'PENDING_CORRECTION'; save
   audit('CORRECTION_SUBMITTED'); notify manager
}

decide(actor, id, {decision, comment}) {
   cr = loadOr404(id); if (cr.status !== 'PENDING_MANAGER') throw 409 INVALID_STATE_TRANSITION
   if (actor.role === 'MANAGER') { assertManagerOf(actor, cr.employee); assertNotSelf(actor, cr.employee) }
   else requirePermission('attendance.correct.decide')
   transaction:
     if (APPROVED) {
        append correction punches (source:'CORRECTION', correctionRequest: cr._id)
        recompute(attendance)
        att.originalValues = cr.originalValues
        cr.appliedAt = now
     } else {
        recompute(attendance)          // restores derived status from untouched raw punches
     }
     cr.status = decision === 'APPROVED' ? 'APPROVED' : 'REJECTED'
     cr.approvalSteps.push({ ...decision, approver: actor.employeeId, decidedAt: now })
     att.status = deriveStatus(...)     // never left as PENDING_CORRECTION
     audit(`CORRECTION_${decision}`)
   notify employee
}
```

---

## 11. Reports module

### 11.1 Query contracts

| Report                 | Primary filter                         | Aggregation                                                                     |
| ---------------------- | -------------------------------------- | ------------------------------------------------------------------------------- |
| Daily attendance       | `{department, workDate}`               | `attendances` join employees; include roster rows with no attendance (gap fill) |
| Weekly / Monthly       | `{department, dateObj range}`          | `$match` then `$group` by employee with `$sum` of statuses                      |
| Department-wise        | `{dateObj range}`                      | `$group` by department then status                                              |
| Shift-wise staffing    | `{dateObj range}`                      | `rosterentries` join roster (status PUBLISHED) group by shift+date              |
| Late arrivals          | `{dateObj range, lateMinutes > 0}`     | `attendances`                                                                   |
| Overtime               | `{dateObj range, overtimeMinutes > 0}` | `attendances`, optional `overtimeApproved` filter                               |
| Leave utilization      | `{year}`                               | `leaveapplications` + `leavebalances` per type                                  |
| Leave approval history | `{dateObj range, status}`              | `leaveapplications` with `approvalSteps` flattened                              |
| Weekly roster          | `{department, weekStart}`              | `rosterentries` + shifts                                                        |

### 11.2 Export pipeline

```
streamExport({report, filters, format}) {
   assertScope(actor, filters)                      // RPT-04
   countApprox = estimateCount(filters)
   if (countApprox > settings.exportMaxRows) throw 413 EXPORT_TOO_LARGE
   cursor = model.find(buildFilter(filters)).lean().cursor()
   writer = format === 'csv' ? CsvWriter(res) : ExcelWriter(res)
   for await (doc of cursor) writer.writeRow(mapRow(doc))
   writer.end()
   audit('REPORT_EXPORTED', { report, filters, rows: writer.rowCount })
}
```

`res.setHeader('Content-Disposition', 'attachment; filename="attendance-2026-11.csv"')` and
`Content-Type` (`text/csv` / the XLSX MIME). Streaming keeps memory flat (`NFR-P4`, `ADR-15`).

---

## 12. Dashboard read models

Dashboards use a **single aggregation per role** to avoid N+1 (`DSH-01`, `NFR-P2`):

```
getAdminDashboard(date = today) {
  [
    counts,          // totalEmployees, activeEmployees, presentToday, absentToday, onLeaveToday
    shiftHeadcount,  // group rosterentries by shift for today
    pendingLeaves,   // leaveapplications status in [PENDING_MANAGER, PENDING_ADMIN]
    upcomingShifts,  // rosterentries changed in last 7 days on published rosters
    deptDistribution,// employees grouped by department
    trend14,         // attendances grouped by workDate for last 14 days
    recentActivity   // auditlogs latest 20, redacted
  ] = await Promise.all([...])
  return assembled
}
```

Manager dashboard injects `{$in: scopeDepartmentIds}` into every clause and additionally restricts
leave queries to `reportingManager === actor.employeeId` for the "my approvals" queue.

---

## 13. Cross-module transaction boundaries

| Operation            | Documents touched in one transaction                                      | Isolation need                                   |
| -------------------- | ------------------------------------------------------------------------- | ------------------------------------------------ |
| Employee create      | `employees`, `users`, `leavebalances`, `counters`, `auditlogs`            | Required                                         |
| Leave submit         | `leaveapplications`, `leavebalances`, `auditlogs`                         | Required                                         |
| Leave final approve  | `leaveapplications`, `leavebalances`, `attendances` (N rows), `auditlogs` | Required                                         |
| Leave reject         | `leaveapplications`, `leavebalances`, `auditlogs`                         | Required                                         |
| Correction approve   | `attendancecorrections`, `attendancepunches`, `attendances`, `auditlogs`  | Required                                         |
| Roster publish       | `rosters`, `rosterversions`, `auditlogs`                                  | Required                                         |
| Punch in/out         | `attendances`, `attendancepunches`                                        | **Recommended** (unique index is the real guard) |
| Notification fan-out | `notifications`                                                           | Not needed (idempotency key is the guard)        |

---

## 14. Testing strategy per module

| Layer          | Tool                                         | What must be covered                                                                       |
| -------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `time.js`      | Jest unit                                    | DST, midnight rollover, Monday-of, night shift instants — 100 %                            |
| `deriveStatus` | Jest table test                              | All 12 truth-table rows × settings variations                                              |
| Services       | Jest + `mongodb-memory-server` (replica set) | Each guard clause, each conflict code, idempotency of `recompute` and `backfillAttendance` |
| Routes         | Supertest                                    | Status codes, envelope shape, permission denials (T1–T14 in doc 02)                        |
| Integration    | Supertest + seeded fixtures                  | The 7 acceptance scenarios in [01-SRS §5](./01-srs.md#5-acceptance-of-the-whole-system)    |
| Frontend       | Vitest + Testing Library                     | Form validation, punch state machine, permission-driven rendering                          |
| E2E (phase 11) | Playwright                                   | Three-role happy paths + one denial path per role                                          |

**Non-negotiable tests (write these first, they catch the spec's hard requirements):**

1. Punch out at 06:05 next day for a 22:00 shift → attendance belongs to the previous work date.
2. Auto-absent does not fire before `start + grace + offset` for a night shift.
3. A leave spanning a weekend counts only working days.
4. Duplicate punch-in is rejected; punch-out without punch-in is rejected.
5. Manager cannot read another department's attendance (T5/T6).
6. Leave is not approved until both steps complete; balance moves `pending → used` exactly once.
7. Publishing a roster with an overlap error is blocked; publishing with only under-staffing succeeds.
