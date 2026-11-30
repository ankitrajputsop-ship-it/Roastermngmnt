# 05 — High-Level Design (HLD) Architecture

**Spec reference:** §14 Security, §16 Development Approach, §1 Technology Stack.

---

## 1. System context

```mermaid
flowchart TB
    subgraph Clients
        ADMIN[Admin / HR<br/>React SPA]
        MGR[Manager<br/>React SPA]
        EMP[Employee<br/>React SPA / mobile browser]
    end

    subgraph Edge
        LB[Reverse proxy / TLS<br/>nginx or platform edge]
    end

    subgraph App["Node.js Application"]
        API[Express REST API]
        SIO[Socket.IO server]
        CRON[node-cron scheduler]
    end

    subgraph Data
        MONGO[(MongoDB replica set)]
        FS[(File storage<br/>local disk / S3-compatible)]
    end

    subgraph External
        SMTP[SMTP provider]
    end

    ADMIN --> LB
    MGR --> LB
    EMP --> LB
    LB --> API
    LB --> SIO
    API --> MONGO
    API --> FS
    SIO --> MONGO
    CRON --> MONGO
    API -.->|channel adapter| SMTP
    SIO -.->|websocket upgrade| ADMIN
```

**Key characteristics**

- One deployable Node process serves REST + WebSocket + scheduler (simple, cheap). The scheduler is
  disabled on secondary instances via `ENABLE_SCHEDULER=false`.
- Stateless HTTP tier: JWT only, no server-side session store → scale by adding instances.
- Socket.IO shares the HTTP server; with > 1 instance a Redis adapter is required (`REDIS_URL`).

---

## 2. Layered architecture (backend)

```mermaid
flowchart TD
    subgraph Presentation
        R[routes/*.routes.js<br/>path + middleware wiring]
        C[controllers/*.controller.js<br/>req/res mapping only]
    end
    subgraph Cross-cutting
        MW[middleware<br/>authenticate · requirePermission · validate · rateLimit · errorHandler]
    end
    subgraph Domain
        S[services/*.service.js<br/>business rules · transactions]
        V[validators/*.schema.js<br/>Zod]
        G[services/guards.js<br/>scope assertions]
    end
    subgraph Infrastructure
        M[models/*.model.js<br/>Mongoose schemas + indexes]
        U[utils<br/>time · crypto · csv · errors · logger]
        J[jobs/*.job.js]
        EV[events/emitter.js]
        CH[channels/*.channel.js]
    end
    R --> MW --> C --> S --> M
    S --> G
    S --> U
    S --> EV
    EV --> CH
    J --> S
    V -.->|used by| C
```

**Dependency rule (enforced by review):**
`routes → controllers → services → models`. Nothing below may import upward.
`services` must never receive `req` or `res`; they receive `(actor, dto)` and return plain data.
This makes every business rule unit-testable without HTTP.

---

## 3. Module decomposition

```mermaid
flowchart LR
    AUTH[auth] --> USR[users]
    AUTH --> EMP[employees]
    DEP[departments] --> EMP
    EMP --> DEP
    SFT[shifts]
    RST[rosters] --> SFT
    RST --> EMP
    RST --> LV
    RST --> HOL[holidays]
    ATT[attendance] --> RST
    ATT --> LV
    ATT --> HOL
    ATT --> CORR[corrections]
    LV --> BAL[leavebalances]
    LV --> LT[leavetypes]
    NTF[notifications] --> EVENTS[(domain events)]
    RPT[reports] --> ATT
    RPT --> LV
    RPT --> RST
    DSH[dashboards] --> RPT
    AUD[audit] --> ALL[(all modules)]
```

| Module          | Owns                                                       | Depends on                                    | Emits events                                                      |
| --------------- | ---------------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------- |
| `auth`          | login, refresh, logout, me                                 | users, employees, departments                 | `USER_LOGGED_IN`, `TOKEN_REUSE_DETECTED`                          |
| `departments`   | CRUD, deactivate                                           | employees (count, head, manager)              | `DEPARTMENT_UPDATED`                                              |
| `employees`     | CRUD, deactivate, balances seed                            | departments, shifts (default), leavetypes     | `EMPLOYEE_CREATED`, `EMPLOYEE_DEACTIVATED`                        |
| `shifts`        | CRUD, deactivate                                           | rosters (usage check)                         | `SHIFT_UPDATED`                                                   |
| `rosters`       | header, cells, generate, copy, validate, publish, versions | employees, shifts, leaves, holidays, settings | `ROSTER_PUBLISHED`, `SHIFT_CHANGED`, `ROSTER_CONFLICT_FROM_LEAVE` |
| `attendance`    | punch, day view, reports input, recompute                  | rosters, shifts, leaves, holidays, settings   | `PUNCH_IN`, `PUNCH_OUT`, `ATTENDANCE_FLAGGED`                     |
| `corrections`   | submit, decide                                             | attendance, employees                         | `CORRECTION_SUBMITTED`, `CORRECTION_DECIDED`                      |
| `leave`         | types, balances, applications, decisions                   | employees, departments, holidays, settings    | `LEAVE_*`                                                         |
| `notifications` | persist, list, read, socket fan-out, email adapter         | all (via events)                              | —                                                                 |
| `reports`       | query + export                                             | attendance, leave, rosters                    | `REPORT_EXPORTED`                                                 |
| `dashboards`    | aggregation read models                                    | reports, rosters, leave                       | —                                                                 |
| `audit`         | append, query                                              | —                                             | —                                                                 |
| `settings`      | singleton config + cache                                   | —                                             | `SETTINGS_UPDATED`                                                |

---

## 4. Request lifecycle

```mermaid
sequenceDiagram
    participant C as Client
    participant X as Express
    participant RL as rateLimit
    participant A as authenticate
    participant P as requirePermission
    participant Z as Zod validate
    participant CT as Controller
    participant SV as Service
    participant DB as MongoDB
    participant EH as errorHandler

    C->>X: HTTP request (+ Bearer token)
    X->>RL: global limiter check
    RL->>A: pass
    A->>DB: load user (isActive, tokenVersion)
    A->>P: req.auth populated
    P->>P: role -> permission map
    P->>Z: authorized
    Z->>CT: parsed, stripped payload
    CT->>SV: (actor, dto)
    SV->>SV: guards (self / department scope)
    SV->>DB: scoped query / transaction
    DB-->>SV: result
    SV-->>CT: domain object
    CT-->>C: 200 { success: true, data }
    Note over SV,EH: any throw -> next(err)
    EH-->>C: { success: false, error: { code, message, details } }
```

**Response envelope (fixed contract)**

```json
// success
{ "success": true, "data": { }, "meta": { "page": 1, "limit": 20, "total": 134, "totalPages": 7 } }
// error
{ "success": false, "error": { "code": "INSUFFICIENT_REST", "message": "…", "details": [ ] }, "requestId": "…" }
```

---

## 5. Real-time architecture

```mermaid
flowchart LR
    SV[Service] -->|emitDomainEvent| EB[(EventEmitter / emitter.js)]
    EB --> LH[notification.listener]
    LH --> RES[resolveRecipients]
    RES --> NP[(notifications insert)]
    NP --> IO[Socket.IO]
    IO --> RM1[room user:&lt;id&gt;]
    IO --> RM2[room dept:&lt;id&gt;]
    IO --> RM3[room role:ADMIN]
    LH --> CHN[channel adapter]
    CHN --> MAIL[SMTP / Console]
```

**Handshake auth** — the client sends `auth: { token }`; the server verifies the JWT and rejects
`connect_error` on failure. After connect, the socket joins `user:{userId}` and, if applicable,
`dept:{departmentId}`; ADMIN also joins `role:ADMIN`.

**Events emitted to clients**

| Event                       | Room        | Payload                                                 |
| --------------------------- | ----------- | ------------------------------------------------------- |
| `notification:new`          | `user:{id}` | `{ id, type, title, body, actionUrl, createdAt }`       |
| `notification:unread-count` | `user:{id}` | `{ count }`                                             |
| `roster:published`          | `dept:{id}` | `{ rosterId, weekStart, version }`                      |
| `attendance:changed`        | `dept:{id}` | `{ employeeId, workDate, status }` (manager dashboards) |
| `leave:updated`             | `dept:{id}` | `{ applicationId, status }`                             |
| `session:revoked`           | `user:{id}` | `{}` → client logs out                                  |

**Delivery guarantee:** notifications are persisted _before_ emission. The SPA fetches
`GET /notifications?unread=true` on mount and on `reconnect`, so a missed socket event is always
recoverable. Socket events are an accelerator, never the source of truth (ADR-12).

---

## 6. Notification event catalogue

| `type`                                        | Trigger                              | Recipients           | Email default |
| --------------------------------------------- | ------------------------------------ | -------------------- | ------------- |
| `ROSTER_PUBLISHED`                            | Roster published                     | affected employees   | ✔             |
| `SHIFT_CHANGED`                               | Published roster edited              | changed employees    | ✔             |
| `LEAVE_SUBMITTED`                             | Employee applies                     | step-1 approver      | ✔             |
| `LEAVE_MANAGER_APPROVED`                      | Step 1 approve                       | employee + admins    | ✔             |
| `LEAVE_MANAGER_REJECTED`                      | Step 1 reject                        | employee             | ✔             |
| `LEAVE_APPROVED`                              | Final approve                        | employee + manager   | ✔             |
| `LEAVE_REJECTED_ADMIN`                        | Final reject                         | employee + manager   | ✔             |
| `LEAVE_CANCELLED`                             | Cancel                               | approvers + employee | —             |
| `CORRECTION_SUBMITTED`                        | Correction raised                    | manager or admin     | —             |
| `CORRECTION_APPROVED` / `CORRECTION_REJECTED` | Decision                             | employee             | —             |
| `MISSING_PUNCH_OUT`                           | Job                                  | employee             | ✔             |
| `AUTO_SESSION_CLOSED`                         | Job                                  | employee             | —             |
| `ROSTER_CONFLICT_FROM_LEAVE`                  | Leave approved onto published roster | admins               | —             |
| `LEAVE_BALANCE_ADJUSTED`                      | Admin adjusts                        | employee             | —             |
| `PARTIAL_STAFFING_WARNING`                    | Roster publish with warnings         | admins               | —             |

---

## 7. Scheduler design

- Implemented with `node-cron`, registered only when `ENABLE_SCHEDULER=true`.
- Every job wrapped in `withJobLock(jobId, ttlMs, fn)`: acquire → run → persist state → release.
- A job **must** be idempotent: re-running it must not create duplicates (guaranteed by unique indexes
  and status preconditions, e.g. only `NOT_STARTED` rows are auto-absented).
- Failures increment `consecutiveFailures`; 3 consecutive failures raise an Admin notification.
- Job list and schedules: [03-workflows §9](./03-workflows.md#9-scheduled-jobs).

---

## 8. Security architecture

| Control          | Implementation                                                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Password storage | bcrypt cost 12, `select:false` on `passwordHash`                                                                                                              |
| Token signing    | HS256 with `JWT_ACCESS_SECRET` (≥ 64 chars), `issuer`/`audience` claims verified                                                                              |
| Refresh storage  | SHA-256 hash only; raw value lives only in the cookie                                                                                                         |
| Cookie           | `httpOnly`, `SameSite=Strict`, `Secure` in prod, `path=/api/v1/auth`                                                                                          |
| CSRF             | Access token in `Authorization` header (not a cookie) → classic CSRF is not applicable; refresh cookie is `SameSite=Strict` + origin check on `/auth/refresh` |
| Headers          | `helmet()` with explicit CSP: `default-src 'self'`, `img-src 'self' data: blob:`, `connect-src 'self' <api>`                                                  |
| CORS             | allow-list from `CORS_ORIGINS`, `credentials: true`, no wildcard with credentials                                                                             |
| Rate limits      | `/auth/login` 5/15 min per email+IP; `/auth/refresh` 10/15 min; global 300/min/IP; write endpoints 60/min/user                                                |
| Injection        | Zod validation + `$`-key stripping + `mongoose.set('strictQuery', true)` + `sanitizeFilter`                                                                   |
| IDOR             | scope-derived query filters (ADR-11)                                                                                                                          |
| File upload      | magic-byte sniff, MIME whitelist (`pdf,jpg,jpeg,png`), 5 MB cap, UUID filename, non-public storage, authorised download route                                 |
| Secrets          | `dotenv` + boot-time schema validation; no defaults for secrets in prod                                                                                       |
| Audit            | immutable `auditlogs`, redacted `before/after`                                                                                                                |
| Dependency risk  | `npm audit` gate in CI; lockfile committed                                                                                                                    |

**Never-trust list (spec §14) — explicit handling**

| Untrusted input              | Handling                                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------------------------- |
| `role`                       | Never read from body. Only `users.role` from token; only Admin may change it, via a dedicated route. |
| `employeeId` path/body param | Validated as ObjectId, then passed through `assertSelf`/`assertDepartmentScope`.                     |
| `departmentId` query param   | Intersected with actor scope (`$and`), never replaces it.                                            |
| `punchedAt`                  | Not in the punch schema at all; ignored if sent.                                                     |
| `totalDays` (leave)          | Recomputed server-side; request value discarded.                                                     |
| `status` transitions         | Validated against the state machine, not accepted blindly.                                           |
| `version` (roster)           | Compared against the stored version → `409 STALE_ROSTER`.                                            |

---

## 9. Error taxonomy

| HTTP | Code                                                                                                                                                                                                                                      | When                                                     |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 400  | `BAD_REQUEST`                                                                                                                                                                                                                             | Malformed body/JSON                                      |
| 401  | `UNAUTHENTICATED` / `TOKEN_EXPIRED` / `TOKEN_REUSE_DETECTED` / `ACCOUNT_DISABLED`                                                                                                                                                         | Auth failures                                            |
| 403  | `FORBIDDEN` / `SELF_APPROVAL_FORBIDDEN` / `OUT_OF_SCOPE`                                                                                                                                                                                  | Authorization                                            |
| 404  | `NOT_FOUND`                                                                                                                                                                                                                               | Missing or soft-deleted resource                         |
| 409  | `ALREADY_PUNCHED_IN` `NO_OPEN_SESSION` `OUTSIDE_PUNCH_WINDOW` `SHIFT_OVERLAP` `INSUFFICIENT_REST` `EMPLOYEE_ON_LEAVE` `DUPLICATE_CORRECTION` `OVERLAPPING_LEAVE` `STALE_ROSTER` `ROSTER_HAS_ERRORS` `SHIFT_IN_USE` `DEPARTMENT_NOT_EMPTY` | Domain conflicts                                         |
| 413  | `EXPORT_TOO_LARGE` `PAYLOAD_TOO_LARGE`                                                                                                                                                                                                    | Size caps                                                |
| 422  | `VALIDATION_ERROR` `INSUFFICIENT_BALANCE` `MAX_DAYS_EXCEEDED` `DOCUMENT_REQUIRED` `NO_WORKING_DAYS` `CIRCULAR_REPORTING`                                                                                                                  | Semantic validation                                      |
| 429  | `RATE_LIMITED` `ACCOUNT_LOCKED`                                                                                                                                                                                                           | Throttling                                               |
| 500  | `INTERNAL_ERROR`                                                                                                                                                                                                                          | Unexpected (logged with `requestId`, message not leaked) |

`AppError` subclasses: `ValidationError`, `AuthError`, `ForbiddenError`, `NotFoundError`,
`ConflictError`, `BusinessRuleError`, `RateLimitError`. The single `errorHandler` maps them; a
Mongoose `MongoServerError` with code `11000` is translated to `409 DUPLICATE_KEY` with the offending
field extracted from `keyPattern`.

---

## 10. Configuration

```bash
# .env.example (backend)
NODE_ENV=development
PORT=5000
MONGO_URI=mongodb://localhost:27017/wms?replicaSet=rs0
JWT_ACCESS_SECRET=            # >= 64 chars
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL=7d
CORS_ORIGINS=http://localhost:5173
ORG_TIMEZONE=Asia/Kolkata
ENABLE_SCHEDULER=true
REDIS_URL=                    # optional, enables socket adapter + rate-limit store
LOG_LEVEL=info
UPLOAD_DIR=./storage
MAX_UPLOAD_MB=5
EXPORT_MAX_ROWS=50000
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
MAIL_FROM="WMS <no-reply@example.com>"
SEED_ADMIN_EMAIL=admin@example.com
SEED_ADMIN_PASSWORD=
```

Boot validates this with a Zod schema and **exits non-zero** if invalid (`NFR-SEC7`).

---

## 11. Deployment topology

```mermaid
flowchart TB
    subgraph Internet
        U[Users]
    end
    subgraph Edge
        NG[nginx<br/>TLS · gzip · static client build]
    end
    subgraph Compute
        N1[Node instance A<br/>ENABLE_SCHEDULER=true]
        N2[Node instance B<br/>ENABLE_SCHEDULER=false]
    end
    subgraph Data
        M[(MongoDB replica set<br/>3 nodes)]
        R[(Redis<br/>optional)]
        S[(Object storage<br/>uploads)]
    end
    U --> NG
    NG -->|/api · /socket.io| N1
    NG -->|/api · /socket.io| N2
    NG -->|/| STATIC[SPA files]
    N1 --> M
    N2 --> M
    N1 -.optional.-> R
    N2 -.optional.-> R
    N1 --> S
    N2 --> S
```

**Minimum viable production:** 1 Node instance + MongoDB Atlas replica set + managed static hosting.
**Horizontal scale:** add instances behind the proxy, set `ENABLE_SCHEDULER=false` on all but one,
enable Redis for the socket adapter.

---

## 12. Observability

- `pino` JSON logs; every request gets a `requestId` (from `X-Request-Id` or generated), echoed in
  responses and included in error logs and audit rows.
- `GET /health` → `{status, uptime, db: 'up', scheduler: 'up', version}`.
- `GET /health/ready` → 503 until Mongo is connected.
- Authorization denials, token reuse, and rate-limit hits are logged at `warn` with actor + IP.
- Job state is queryable by Admin via `GET /system/jobs`.

---

## 13. Non-goals enforced by architecture

| Non-goal                       | Architectural guard                                                                                                                                   |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Payroll                        | No salary/currency model exists; overtime is exported, not computed into money                                                                        |
| Employee-driven roster changes | No `POST /rosters/:id/requests` route; only Admin mutates rosters                                                                                     |
| Direct attendance editing      | No `PATCH /attendance/:id` route exists at all                                                                                                        |
| Multi-tenant                   | `orgId` is reserved but every query assumes one org; adding tenancy later means adding `orgId` to all unique indexes (documented as future migration) |
