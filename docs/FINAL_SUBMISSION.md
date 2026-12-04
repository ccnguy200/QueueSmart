# QueueSmart — Final Project Submission (paste-ready sections)

## 1. GitHub Repository Link (5 points)
https://github.com/ccnguy200/QueueSmart

Complete project: front end (`html_files/`, `javascript_files/`, `styles.css`), backend
(`routes/`, `server.js`), and database (`tables/`, SQLite via Sequelize).

## 2. Code Coverage Report (2 points)
Command: `npm test`

| Metric | Coverage |
|---|---|
| Test suites | 10 passed |
| Tests | 147 passed |
| Statements | 89.04% |
| Branches | 81.40% |
| Functions | 91.17% |
| Lines | 88.91% |

Requirement ≥ 70–80% — met on all metrics. (Attach a screenshot of the `npm test` table.)

## 3. Project Demo (3 points)
See `docs/DEMO_RUNBOOK.md`. It covers, in order: user login + queue interaction,
admin service/queue management, database-backed persistence, the reporting feature,
and the smart features (wait-time estimate, notification timing). All team members present and take a section.

## 4. Team Contributions (3 points)
Validated by GitHub commit history:

| Member | Contributions |
|---|---|
| Caroline Jensen (csjensen16) | UserCredentials, UserProfile, authentication, database config; reporting walkthrough |
| Iluku Olamide (olamide100x) | Service + Queue tables, admin queue/services/history, reporting module + admin auth, smart-feature surfacing, sample report |
| Chen Jinjian (chenjinjian7) | NotificationHistory table, notification module + bell (joined / almost your turn / served / missed / left queue), per-user participation history, smart notification timing, login check on every page, QA and bug fixes across the app, tests |
| Christina Nguyen (ccnguy200) | Database configuration, QueueEntry, user queue, calendar |

All four members have commits on `main`; the counts are on GitHub under Insights → Contributors.

## 5. Report Generation Example (3 points)

**Example file:** `reports/sample-report.csv` (a real CSV produced by the app).

**How it was generated:** the admin opens **Reports** (`html_files/admin_page/admin_reports.html`),
optionally sets From/To/Service filters, clicks **Generate Report**, then **Export CSV**.
That calls `GET /api/admin/reports/export.csv`.

**What it includes:**
- **Totals** — Served, Missed, Left, Average Wait (min), No-Show Rate (%)
- **By Service** — per-service Served/Missed/Left, Average Wait, Priority, Duration
- **By User** — user email, Full Name (from UserProfile), Served/Missed/Left, Total Wait

**Who can access it:** administrators only. The `/api/admin/reports*` and `/api/admin/queue*`
routes require a server-issued admin session (httpOnly `qs_admin` cookie set at admin login,
or an `x-admin-token` header for API clients); unauthenticated requests get **403**.

## Smart / AI-Assisted Feature (write-up)
**What it is:** a history-based wait-time estimator. For each service it averages the
**actual wait times of past served visits** (from NotificationHistory) and blends that with
the service's baseline duration (70% history / 30% baseline). The join screen shows the
result as **"Smart Estimate: ~X min per person (based on N past served visits)"** and the
total estimated wait for the next joiner.

**Why it's smart:** it adapts to how long a service actually takes instead of using one fixed
number, so estimates improve as more people are served.

**How it helps:** users get a realistic wait before joining, and the number is explainable
("based on N past visits").

**How it fits the system:** it uses existing data (NotificationHistory served records) and is
exposed at `GET /api/queue/smart-estimate?service=Name`; the join page consumes it directly.

**Second smart feature — smart notification timing (Jinjian):**

**What it is:** the "almost your turn" notification is timed by the predicted time left instead of a
fixed place in line. A user is notified when their smart wait time (people ahead × the history-based
minutes per person above) is **10 minutes or less**, or when they reach #2 — then once more at #1.

**What makes it "smart":** the alert point follows each service's real pace. In a fast queue
(Tutoring, ~4 min per person) the alert comes at #3, in a slow one (Academic Advising, ~20 min) it
stays at #2, and it moves on its own as the served history changes. Each person gets one "coming up"
alert and one "it's your turn" alert at #1; moving closer does not repeat it, but someone who drops out of the
window (for example with Running Late) is told again when they come back.

**How it improves the experience:** everyone gets about the same ~10-minute heads-up, which is enough
to walk back from anywhere inside the 0.5-mile location check, so fewer people miss their turn.

**How it integrates:** it reuses the smart estimate already stored on every queue entry and the
existing NotificationHistory table and bell, and runs at the same points as before (after every join,
leave, serve, no-show and reorder). The same rule (#2 or closer, or 10 minutes or less) is used by
`isAlmostTurn` in `routes/notifications.js` and repeated in the bell banner, the Queue Status
"Almost Ready" step and the admin Queue Management label.
