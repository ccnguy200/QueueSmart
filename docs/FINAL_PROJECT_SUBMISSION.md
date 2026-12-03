# QueueSmart — Final Project Submission

**Team:** Caroline Jensen · Iluku Olamide · Jinjian Chen · Christina Nguyen
**Project:** QueueSmart — Smart Queue Management Application

---

## 1. GitHub Repository Link (5 points)

https://github.com/ccnguy200/QueueSmart

Complete, integrated project:
- **Front end:** `html_files/`, `javascript_files/`, `styles.css`
- **Backend APIs:** `routes/`, `server.js`
- **Database:** `tables/` (SQLite via Sequelize)

---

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

Requirement ≥ 70–80% — met on all metrics. (Screenshot of the `npm test` table attached.)

---

## 3. Project Demo (3 points)

### Setup (before the demo)
```
npm run reset-db
npm run seed-demo      # seeds services, an admin, users, 5 history records, 3 waiting people
npm start
```
- **Admin login:** `admin@school.edu` / `password12`
- `seed-demo` creates the past served history the smart feature uses, so you do **not** need to
  serve people before showing it. Open all screens in the same browser (admins use a session cookie).

### Demo order
1. **Caroline — Intro + Authentication + Database Persistence.**
   Register a new user (`html_files/home_page/register.html`), log in (`login.html`), land on the
   User Dashboard. Shows login and that the account was stored (UserCredentials/UserProfile).

2. **Christina — User Queue + Smart Wait-Time.**
   Open Join Queue (`html_files/user_page/join_queue.html`), select **Academic Advising**. Point at
   the **Smart Estimate: ~20 min per person (based on 2 past served visits)** and the **Estimated
   Wait Time (~40 min)**. Complete the location check and card fields, join, and show Queue Status.

3. **Chen — History + Notifications.**
   Open the notification bell and History (`html_files/user_page/history.html`); show the
   Served / Missed / Left-Queue records.

4. **Iluku — Admin Service + Queue Management.**
   **Log in as admin** (`admin@school.edu` / `password12`). Open Service Management
   (`html_files/admin_page/service_management.html`) to create/edit a service, then Queue Management
   (`queue_management.html`) to serve / no-show / reorder and show wait times recalculating.

5. **Caroline — Admin Reporting + Export.**
   Open Reports (`html_files/admin_page/admin_reports.html`), set optional filters, click
   **Generate Report**, show Totals / By Service / By User (with names), then **Export CSV**.

---

## 4. Team Contributions (3 points)

Validated by GitHub commit history:

| Member | Contributions |
|---|---|
| Caroline Jensen (csjensen16) | UserCredentials, UserProfile, authentication, database configuration; reporting walkthrough |
| Iluku Olamide (olamide100x) | Service + Queue tables, admin queue/services/history, reporting module + admin authorization, smart-feature surfacing, sample report |
| Chen Jinjian (chenjinjian7) | NotificationHistory table, notifications, history |
| Christina Nguyen (ccnguy200) | Database configuration, QueueEntry, user queue, calendar |

Commit counts on `main`: **Jinjian 58 · Iluku 75 · Christina 43 · Caroline 39**.

---

## 5. Report Generation Example (3 points)

**Example file:** `reports/sample-report.csv` (a real CSV produced by the application).

**How it was generated:** an administrator opens **Reports**
(`html_files/admin_page/admin_reports.html`), optionally sets From/To/Service filters, clicks
**Generate Report**, then **Export CSV**. That calls `GET /api/admin/reports/export.csv`.

**What it includes:**
- **Totals** — Served, Missed, Left, Average Wait (min), No-Show Rate (%)
- **By Service** — per-service Served / Missed / Left, Average Wait, Priority, Duration
- **By User** — user email, Full Name (from UserProfile), Served / Missed / Left, Total Wait

**Who can access it:** administrators only. The `/api/admin/reports*` and `/api/admin/queue*`
routes require a server-issued admin session (an httpOnly `qs_admin` cookie set at admin login, or
an `x-admin-token` header for API clients). Unauthenticated requests receive **403**.

---

## Smart / AI-Assisted Feature

**What it is:** a history-based wait-time estimator. For each service it averages the **actual wait
times of past served visits** (`NotificationHistory`) and blends that with the service's baseline
duration (70% history / 30% baseline).

**What makes it "smart":** it adapts to how long a service actually takes instead of using one fixed
number, so estimates improve as more people are served.

**How it improves the experience:** users get a realistic, explainable wait before joining — shown
on the join screen as *"Smart Estimate: ~X min per person (based on N past served visits)"* plus the
total estimated wait for the next joiner.

**How it integrates:** it reads existing data (served history), is exposed at
`GET /api/queue/smart-estimate?service=Name`, and the join page consumes it directly.
