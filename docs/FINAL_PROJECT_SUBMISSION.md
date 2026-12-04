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
- **Database design (ERD):** `docs/ERD.md` — entity-relationship diagram + relationship table

---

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

Requirement ≥ 70–80% — met on all metrics. (Screenshot of the `npm test` table attached.)

---

## 3. Project Demo (3 points)

### Setup (before the demo)
```
npm run reset-db
npm run seed-demo      # seeds services, an admin, users, 5 history records, 4 waiting people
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

3. **Chen — History + Notifications + smart notification timing.**
   Log in as a seeded user (`alice@school.edu` / `password12`), open the notification bell and History
   (`html_files/user_page/history.html`) to show her Served record. The user from step 2 leaves their
   queue to log a Left-Queue record live. Then, as alice, join Tutoring Services as #3: the bell says
   "almost your turn, about 8 minutes left" right away (the alert is timed by the smart wait time, not
   only by place in line).

4. **Iluku — Admin Service + Queue Management.**
   **Log in as admin** (`admin@school.edu` / `password12`). Open Service Management
   (`html_files/admin_page/service_management.html`) to create a service and edit it (the 3 built-in names are locked), then Queue Management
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
| Chen Jinjian (chenjinjian7) | NotificationHistory table, notification module + bell (joined / almost your turn / served / missed / left queue), per-user participation history, smart notification timing, login check on every page, QA and bug fixes across the app, tests |
| Christina Nguyen (ccnguy200) | Database configuration, QueueEntry, user queue, calendar |

All four members have commits on `main`; the counts are on GitHub under Insights → Contributors.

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

**Example output** (`reports/sample-report.csv`):

```
Totals
Served,Missed,Left,Average Wait (min),No-Show Rate (%)
4,1,1,14,20

By Service
Service,Served,Missed,Left,Average Wait (min),Priority,Duration (min)
Academic Advising,3,1,0,17,High,30
Tutoring Services,1,0,0,4,Low,5
Financial Aid Office,0,0,1,0,Medium,24

By User
User,Full Name,Served,Missed,Left,Total Wait (min)
frank@school.edu,Frank Miller,1,0,0,4
carol@school.edu,Carol Diaz,1,0,0,22
bob@school.edu,Bob Smith,1,0,0,12
alice@school.edu,Alice Johnson,1,0,0,18
erin@school.edu,Erin Park,0,0,1,0
dave@school.edu,Dave Lee,0,1,0,0
```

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

