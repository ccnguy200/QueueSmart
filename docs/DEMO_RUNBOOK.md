# QueueSmart — Final Project Demo Runbook

Corrected to match the current build (real admin login, history-based smart feature).

## Before the demo (setup, ~1 minute)
```
npm run reset-db      # optional: start clean
npm run seed-demo     # creates services, an admin, users, 5 history records, 3 waiting people
npm start
```
- **Admin login:** `admin@school.edu` / `password12`
- The seeded users (alice@…, bob@…) are **data only** — they don't have a usable password.
  For the user demo, **register a fresh user** on the register page.
- `seed-demo` already creates the "past served visits" the smart feature needs — you do **not**
  have to serve people before showing it.
- Open every screen in the **same browser**. The admin pages use an httpOnly admin session
  cookie set at admin login; a brand-new browser must log in as admin first.

## Demo order (matches the team plan)

### 1. Caroline — Intro + Authentication + Database Persistence
- Open **Register** (`/html_files/home_page/register.html`), register a new user, then **Log in** (`/html_files/home_page/login.html`).
- Land on the **User Dashboard** — proves login works and the account was stored (UserCredentials/UserProfile).
- Say: *"Hi, I'm Caroline, and I'll show authentication and database persistence."*

### 2. Christina — User Queue + Smart Wait-Time
- Open **Join Queue** (`/html_files/user_page/join_queue.html`), select **Academic Advising**.
- Point at **Smart Estimate**: *"~20 min per person (based on 2 past served visits)"* and **Estimated Wait Time: ~40 minutes** — computed from real served history, not a fixed formula.
- Do the **location check**, fill the card fields, **Confirm and Join**.
- Show **Queue Status** (`/html_files/user_page/queue_status.html`) with position + wait.
- Say: *"Hi, I'm Christina, and I'll show the smart wait-time feature."*

### 3. Chen — History + Notifications
- Open the **notification bell** and **History** (`/html_files/user_page/history.html`).
- Show the seeded Served / Missed / Left-Queue records; serving in step 4 adds more.
- Say: *"Hi, I'm Chen, and I'll show notifications and participation history."*

### 4. Iluku — Admin Service + Queue Management
- **Log in as admin** (`admin@school.edu` / `password12`) — required; the admin APIs reject non-admin sessions.
- Open **Service Management** (`/html_files/admin_page/service_management.html`): create/edit a service.
- Open **Queue Management** (`/html_files/admin_page/queue_management.html`): serve next / no-show / reorder; show positions and wait times recalculating.
- Say: *"Hi, I'm Iluku, and I'll show admin service and queue management."*

### 5. Caroline — Admin Reporting + Export
- Open **Reports** (`/html_files/admin_page/admin_reports.html`) while still logged in as admin.
- Set an optional From/To/Service filter, click **Generate Report**.
- Show **Totals**, **By Service**, and **By User** (includes full names).
- Click **Export CSV** — downloads `queuesmart-report.csv`.
- Say: *"Hi, I'm Caroline, and I'll show the reporting module and CSV export."*

## Gotchas
- If a screen shows no data, re-run `npm run seed-demo` **before** `npm start`.
- The "Now Serving" lobby screen reads admin data — open it from the admin-authenticated browser.
- Restarting the server logs admins out (sessions are in-memory); log in as admin again.
