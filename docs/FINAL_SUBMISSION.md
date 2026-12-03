# QueueSmart — Final Project Submission (paste-ready sections)

## 1. GitHub Repository Link (5 points)
https://github.com/ccnguy200/QueueSmart

Complete project: front end (`html_files/`, `javascript_files/`, `styles.css`), backend
(`routes/`, `server.js`), and database (`tables/`, SQLite via Sequelize).

## 2. Code Coverage Report (2 points)
Command: `npm test`

| Metric | Coverage |
|---|---|
| Test suites | 8 passed |
| Tests | 106 passed |
| Statements | 88.12% |
| Branches | 77.12% |
| Functions | 87.80% |
| Lines | 87.98% |

Requirement ≥ 70–80% — met on all metrics. (Attach a screenshot of the `npm test` table.)

## 3. Project Demo (3 points)
See `docs/DEMO_RUNBOOK.md`. It covers, in order: user login + queue interaction,
admin service/queue management, database-backed persistence, the reporting feature,
and the smart wait-time feature. All team members present and take a section.

## 4. Team Contributions (3 points)
Validated by GitHub commit history:

| Member | Contributions |
|---|---|
| Caroline Jensen (csjensen16) | UserCredentials, UserProfile, authentication, database config; reporting walkthrough |
| Iluku Olamide (olamide100x) | Service + Queue tables, admin queue/services/history, reporting module + admin auth, smart-feature surfacing, sample report |
| Chen Jinjian (chenjinjian7) | NotificationHistory table, notifications, history |
| Christina Nguyen (ccnguy200) | Database configuration, QueueEntry, user queue, calendar |

Commit counts on `main`: Jinjian 58 · Iluku 75 · Christina 43 · Caroline 39.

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
