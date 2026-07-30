INTEGRATION REFERENCE

Attendance & Employee Integration
Four ways to move attendance and employee data between SalaryMitra and your systems — an API you call, a connector that writes straight into your database, outbound signalling into your HR server, and a device-identity interface for biometric gateways.
PUNCH DATA
/api/v1
PUNCH DATA AUTH
Bearer JWT
DEVICE EMPLOYEE
/internal
DEVICE EMPLOYEE AUTH
Shared secret
PAYLOADS
application/json
TIMESTAMPS
ISO-8601, UTC



DELIVERY OPTIONS

Four ways to connect
Pick per data type — most integrations use one path for attendance and one for employee master data. They can run together.

YOU CALL US

Punch data API
Poll a time window over HTTPS and receive raw punch transactions as JSON. You control timing and storage.

Part one ↓
WE WRITE TO YOU

Live database insert
Our connector authenticates, pulls continuously, and upserts punches straight into a table in your database. No code on your side.

Part two ↓
WE CALL YOU

Employee signalling
When an employee is created or changed, we POST the record to an endpoint on your HR server so your master stays current.

Part three ↓
GATEWAY ↔ US

Device employee API
For a biometric gateway: resolve device identities against employee records and get back the id mapping to stamp on transactions.

Part four ↓
OPTION	DIRECTION	CARRIES	YOU BUILD	LATENCY
Punch data API	You → us	Punches	A polling client	Your poll interval
Live DB insert	Us → your DB	Punches	Nothing — a table and credentials	Near real time
Employee signalling	Us → your API	Employees	One endpoint that accepts a POST	On change
Device employee API	Gateway → us	Identities	Gateway-side calls	On device push
PART ONE

Punch Data API
Read raw punch transactions — the individual in/out events captured by biometric terminals, mobile check-ins, and manual entries. Two calls: log in for a token, then pull a time window. The interface is read-only; punches enter the system from devices, not from here.

POST /api/v1/auth/login   ──▶  accessToken

GET  /api/v1/raw-punch    ──▶  punches within [start_date, end_date]
      Authorization: Bearer          scoped to your company
Obtain an access token

POST
/api/v1/auth/login
NO AUTH
Exchanges credentials for a token. Use the dedicated integration account issued to you — its company determines every record the token can read.

REQUEST

POST /api/v1/auth/login
Content-Type: application/json

{
  "username": "integration_user",
  "password": "••••••••"
}
RESPONSE — 200

{
  "user": {
    "id": "…",
    "username": "integration_user",
    "name": "…",
    "isActive": true,
    "company": { "id": "<uuid>", "name": "…" },
    "role": { "id": "…", "name": "…", "permissions": [ … ] }
  },
  "accessToken":  "<JWT>",
  "refreshToken": "<JWT>"
}
Take accessToken from the response body. The same tokens are also set as cookies for browser clients — a server-to-server client should ignore the Set-Cookie headers and use the body fields.

ERRORS

STATUS	BODY	CAUSE
400	{ errors: [ … ] }	Missing or blank username / password
401	{ error: "Invalid credentials" }	Wrong password, or no such user
403	{ error: "Account not active" }	Account not approved, or deactivated
403	{ error: "…", requiresPasswordChange: true }	First login. The password must be changed once through the web UI before the account can be used programmatically.
500	{ error: "…" }	Server-side failure
Pull a window of punches

GET
/api/v1/raw-punch
BEARER JWT
Returns every punch in a time window visible to your company.

REQUEST

GET /api/v1/raw-punch?start_date=2026-07-30T05:00:00.000Z&end_date=2026-07-30T05:10:00.000Z
Authorization: Bearer <accessToken>
QUERY PARAMETERS

All optional. Company scope is not a parameter — it comes from the token.

PARAMETER	ACCEPTS	EFFECT
start_date	ISO datetime	Lower bound, inclusive
end_date	ISO datetime	Upper bound, inclusive
is_manual	"true" / "false"	Restrict to manual entries, or to device-captured punches. Omit to get both — sending the parameter always narrows the result.
employee	id, CSV of ids, or all	Restrict to specific employees. all applies no filter.
department	id, CSV of ids, or all	Restrict by department.
cost_center	id, or all	Restrict by cost centre.
employment_type	all, or a type id	all spans monthly and weekly.
is_active	"false"	Active employees only by default. Pass false to also include punches by deactivated employees.
RESPONSE — 200

{
  "success": true,
  "data": {
    "punches":    [ /* array of punch objects — see below */ ],
    "columns":    [ /* display hints for the SalaryMitra UI — ignore */ ],
    "totalCount": 42
  },
  "message": "Raw punches retrieved successfully 42 records found"
}
Read data.punches. Treat a missing or non-array value as an empty result rather than an error.

ERRORS

STATUS	BODY	CAUSE
401	{ message: "No token found", requiresLogin: true }	No Authorization header
401	{ message: "Your session has expired…" }	Token no longer usable — log in again
401	{ message: "Your account is currently inactive…" }	The integration account has been deactivated
500	{ success: false, message: "Failed to fetch punches …" }	Query failure
The punch object

Rows are flat. Employee-master fields joined onto the punch arrive dot-prefixed — employee.emp_code is a single key containing a dot, not a nested object, so read it as row["employee.emp_code"].

FIELD	TYPE	MEANING
id	int	Transaction id
emp_code	string	Employee code as entered at the device
punch_time	datetime, UTC	The punch instant
punch_state	string	Punch state reported by the device
verify_type	int	Verification mode used (fingerprint, face, card, …)
terminal_sn	string | null	Device serial number
terminal_alias	string | null	Device display name
terminal_id	int | null	Device record id
area_alias	string | null	Personnel area, short form
area_name	string | null	Personnel area, full name
latitude	float | null	Set for mobile / geotagged punches
longitude	float | null	Set for mobile / geotagged punches
source	smallint | null	Ingestion source
is_attendance	smallint | null	1 when the punch counts toward attendance
punch_direction	smallint | null	0 in/out, 1 in, 2 out. null means the terminal's configured direction applies — not "unknown".
assigned_shift_id	int | null	Shift resolved at ingestion
comment	string | null	Free-text note
upload_time	datetime | null	When the device delivered the record
is_manual	bool | null	Entered by a person rather than captured by a device
canteen_token_no	int | null	Sequential canteen token; canteen machines only
employee_id	string	Employee record id
company_id	uuid	Owning company
employee.emp_code	string	From the joined employee master
employee.first_name	string	From the joined employee master
employee.last_name	string	From the joined employee master
Integration notes

SIZE THE WINDOW, NOT THE PAGE
There is no limit, offset, or cursor parameter — the entire window comes back in one response. A window of minutes is comfortable; a month is not. Poll a short rolling window rather than requesting large ranges.
Timestamps are UTC. Both on the way in (start_date, end_date) and on the way out. Convert at your own boundary.
Overlap your windows and de-duplicate. A rolling window wider than your poll interval means no punch is missed if a poll fails. Use (emp_code, punch_time, terminal_sn) as the natural key — it is unique per punch, so an upsert on it makes repeated delivery harmless.
Windows are time-based, not cursor-based. A punch back-dated outside your current window won't appear — for corrections and manual entries covering earlier dates, run a periodic wider sweep as well as the live poll.
Re-authenticate on 401. The simplest reliable pattern is to hold one token, and on a 401 log in again and retry the request once.
Don't follow redirects. A redirect on these paths means a misconfigured URL or an intermediary, not a moved resource; surfacing it as an error is far easier to diagnose than silently landing on an HTML page. Likewise, treat a non-JSON content-type as a failure.
One company per client. Scope follows the integration account. Multiple companies means multiple accounts and separate polling processes.
PART TWO

Live database delivery
If you would rather not build a polling client, we run one. Our transaction connector authenticates to SalaryMitra, pulls continuously, and writes punches directly into a table in your database. You provide a target and credentials; there is no code to write on your side.

SalaryMitra              transaction connector            your database
───────────              ─────────────────────            ─────────────
punch API      ──JSON──▶  pull rolling window     ──────▶  upsert into
                          convert timestamps               your table
                          de-duplicate                     (near real time)
The connector runs on a short cycle — a poll every 30 seconds over a rolling 10-minute window by default, both tunable. Because each window overlaps the last, a punch is delivered more than once by design and the write is an upsert, so repeated delivery is harmless and a brief network outage self-heals on the next cycle.

SQL Server is the supported target today. The database layer is pluggable, so other targets can be added — tell us what you run.

Target table

We create this table on first run if it doesn't exist, and never alter an existing one. Pre-create it yourself if you'd rather own the DDL — match this shape, and add indexes to suit your own queries.

CREATE TABLE dbo.salary_mitra_raw_punches (
  id              BIGINT IDENTITY(1,1) PRIMARY KEY,
  emp_code        NVARCHAR(64)  NOT NULL,
  punch_time      DATETIME2(0)  NOT NULL,
  terminal_sn     NVARCHAR(128) NULL,
  terminal_alias  NVARCHAR(128) NULL,
  area_alias      NVARCHAR(128) NULL,
  source          INT           NULL,
  is_attendance   BIT           NULL,
  upload_time     DATETIME2(0)  NULL,
  is_manual       BIT           NULL,
  terminal_id     INT           NULL,
  pulled_at       DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_raw_punches_emp_time_terminal
    UNIQUE (emp_code, punch_time, terminal_sn)
);
The table name is configurable. Rows are matched on (emp_code, punch_time, terminal_sn) — the natural key of a punch. A match updates the remaining columns; a new key inserts. pulled_at records when we wrote the row, which is useful if you drive downstream jobs off it.

TIMESTAMPS ARE WRITTEN AS LOCAL WALL-CLOCK
The API carries UTC, but punch_time and upload_time are converted to IST (UTC+05:30) before insert, so that reading the column gives you the time shown on the clock at the site. Don't apply a second conversion. If your database expects UTC instead, say so during setup — it's a configuration change, not a redesign.
Each cycle writes inside a single transaction and rolls back as a unit on failure, so you never see a half-written batch. Fields the punch API returns that this table doesn't carry — geolocation, punch direction, shift, canteen token, employee names — can be added on request.

What we need from you

Host, port, database name, and a login for the connector.
Permission to CREATE TABLE in the target schema, or a pre-created table matching the shape above. Ongoing, the login needs only SELECT, INSERT and UPDATE on that one table.
Network reachability from wherever the connector runs — your site or ours — and whether TLS to the database is required.
Your preferred poll interval and window, if not the defaults.
PART THREE

Employee signalling
Attendance data is only useful if both systems agree on who the people are. Rather than have you poll for employee changes, we push: when an employee is created or their details change in SalaryMitra, we call an endpoint on your HR server with the current record.

SalaryMitra                                    your HR server
───────────                                    ──────────────
new employee   ─┐
                ├─▶  POST https://your-host/…/employees  ─▶  create or update
employee edit  ─┘         Authorization: …                       2xx = accepted
Two triggers, both firing once the change is committed on our side:

New employee. A person is added — through the web UI, a bulk import, or automatically the first time they punch at a terminal.
Employee change. A field on an existing record is edited. We send the full current record, not a diff, so a missed signal is corrected by the next one.
Payload

The endpoint, its authentication, and the exact field mapping are agreed with you during setup — we adapt to the contract your HR server already exposes rather than asking you to build to ours. The representative shape below shows the fields available to map:

POST https://your-host/api/employees
Content-Type: application/json
Authorization: <as you specify>

{
  "event":      "employee.created",        // or "employee.updated"
  "signalled_at": "2026-07-30T09:41:12.000Z",
  "employee": {
    "emp_code":     "1042",
    "first_name":   "Asha",
    "last_name":    "Menon",
    "gender":       "F",
    "birthday":     "1994-03-18",
    "hire_date":    "2026-07-01",
    "mobile":       "+91…",
    "contact_tel":  "…",
    "card_no":      "…",
    "department_id": "…",
    "position_id":   "…",
    "cost_center_id": "…",
    "emp_type":      1,
    "is_active":     true,
    "create_time":   "2026-07-01T04:30:00.000Z",
    "change_time":   "2026-07-30T09:41:11.000Z"
  }
}
Organisational references are ids by default; we can send resolved names instead, or both, if that suits your import better. Any other field on the employee master can be included — the set above is a starting point, not a limit.

DELIVERY SEMANTICS

Reply 2xx to acknowledge. Anything else is treated as a failure and retried with backoff.
At-least-once. A retry can redeliver a signal you have already applied, so make your handler idempotent — upsert on emp_code, don't blind-insert.
Ordering is not guaranteed across retries. Use change_time to discard a signal older than what you have already stored.
Respond quickly. Acknowledge and process asynchronously; a slow endpoint will hit our timeout and be retried unnecessarily.
What we need from you

The endpoint URL, and whether separate URLs are used for create and update.
How to authenticate — bearer token, shared secret header, basic auth, or mutual TLS.
Your field mapping: which of your fields each SalaryMitra field feeds, and which are mandatory on your side.
Whether your endpoint is reachable from our environment, or needs allow-listing by source address.
A test endpoint we can signal against before going live.
PART FOUR

Device Employee API
Used by a biometric gateway — ADMS, Biomax, ZKTeco TCP, COSEC — to resolve device identities against employee records. It settles one ownership question.

The gateway owns the device identity: the record describing a person as the terminal knows them, including PIN slot, card number, privilege, and verification modes. SalaryMitra owns the employee record and the employee_id that attendance reports join on. When a terminal reports an employee code the gateway has not yet linked, it calls this API to find-or-create the employee record and receive the mapping it needs to stamp transactions.

terminal            gateway                          SalaryMitra
────────            ───────                          ───────────
ATTLOG / USERINFO ─▶ upsert device identity
                     POST /internal/device-employee  ─▶  find-or-create
                                                          employee record,
                                                          link + backfill
                     stamp employee_id       ◀─  { byCode, autoCreated }
                     on transactions
The coupling is optional. A gateway deployed without SalaryMitra skips these calls and still ingests punches — they land keyed by employee code with no employee_id. Every call is best-effort by design: failures are logged and the device flow continues, because ingestion must never stall on the HR application.

PRIVATE INTERFACE
These paths sit outside the public /api/v1 namespace and are not internet-reachable — the reverse proxy blocks /internal/ at the edge. They are intended for a gateway running on the same host or private network, authenticated with a shared secret in the x-internal-secret header. That secret is issued per deployment and must be configured on both sides.
Resolve device employees

POST
/internal/device-employee
SHARED SECRET
Find-or-create an employee record for each device employee in the batch, and return the code → id map.

REQUEST

POST /internal/device-employee
Content-Type: application/json
x-internal-secret: <shared secret>

{
  "company_id": "<uuid>",
  "source": "adms",
  "employees": [
    { "emp_code": "1042", "name": "Asha Menon", "device_employee_id": "<uuid>" },
    { "emp_code": "1043" }
  ]
}
FIELD	REQUIRED	NOTES
company_id	yes	Derived from the terminal that reported the records. Employee codes are unique per company, not globally.
employees	yes	Array. May be empty, but must be an array.
employees[].emp_code	yes	Trimmed. Entries with a blank code are skipped.
employees[].name	no	Used for name backfill — see the write rules below.
employees[].device_employee_id	no	The gateway's device-identity id; linked onto the employee record.
source	no	Origin tag stored on newly created records: adms, nbnext, or easywdms. Anything else defaults to adms.
WHAT IT WRITES

Per employee code. The rules are conservative — a device push never overwrites data a person has entered.

Link. If the employee record exists and has no device identity linked, the supplied device_employee_id is written. An existing link is left alone.
Name backfill. If the record exists, the payload carries a name, and the record has neither a first nor a last name, the payload name becomes the first name. An existing name of either kind blocks the write.
Create. If no record exists, one is created with company_id, emp_code, source, and the optional link and name. The code is returned in autoCreated.
RESPONSE — 200

{
  "success": true,
  "data": {
    "byCode":      { "1042": "<employee-uuid>", "1043": "<employee-uuid>" },
    "autoCreated": [ "1043" ]
  }
}
FIELD	MEANING
byCode	Employee code → employee id, for every code that resolved. Stamp this onto ingested transactions.
autoCreated	Codes for which a record was created on this call. Use it as the trigger to pull USERINFO and biometric templates for those people from your other terminals.
PARTIAL SUCCESS IS A 200
The batch is not transactional. A code that fails to resolve is simply absent from byCode, and the call still returns 200. Compare the codes you sent against the keys you got back — a short map is the only signal.
ERRORS

STATUS	BODY	CAUSE
401	{ success: false, message: "Unauthorized" }	Wrong or missing x-internal-secret
400	{ success: false, message: "company_id and employees[] are required" }	Missing company_id, or employees is not an array
Read an employee

GET
/internal/employee
SHARED SECRET
Reads one employee by code, optionally with the face-image gallery.

REQUEST

GET /internal/employee?company_id=<uuid>&emp_code=1042&with_images=1
x-internal-secret: <shared secret>
company_id and emp_code are both required; omitting either returns 400. Set with_images to 1 to include the gallery as an images array.

RESPONSE — 200

{ "success": true, "data": { "employee": { … , "images": [ … ] } } }
An unknown code is 200 with employee: null, not a 404 — check the field, not the status.
Register a face image

POST
/internal/employee-image
SHARED SECRET
Write the image file to shared storage first, then call this to register the gallery row against the employee.

REQUEST

POST /internal/employee-image
Content-Type: application/json
x-internal-secret: <shared secret>

{
  "company_id":     "<uuid>",
  "emp_code":       "1042",
  "relative_path":  "faces/1042/2026-07-30T10-14-02.jpg",
  "multiple_faces": false,
  "verified":       1,
  "verified_on":    "2026-07-30T10:14:02.000Z"
}
company_id, emp_code and relative_path are required; the rest are optional, and verified_on defaults to now.

RESPONSE — 200

{ "success": true, "data": { "employee": { … }, "image_id": 8134 } }
Two soft-failure shapes to handle. An unknown employee code returns employee: null and image_id: null, and writes nothing. A gallery write that fails returns the employee with image_id: null. Neither is an error status — the file is already stored, so degrade rather than retry.