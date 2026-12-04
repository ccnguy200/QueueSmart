# QueueSmart — Final Project Demo Runbook

Corrected to match the current build (real admin login, history-based smart feature).

## Before the demo (setup, ~1 minute)
```
npm run reset-db      # optional: start clean
npm run seed-demo     # creates services, an admin, users, 5 history records, 4 waiting people
npm start
```
- **Admin login:** `admin@school.edu` / `password12`
- The seeded users (`alice@school.edu`, `bob@…`, `carol@…`, `dave@…`, `erin@…`) log in with `password12`;
  section 3 uses them to show their notifications and History. For the user demo in section 1,
  **register a fresh user** on the register page.
- `seed-demo` already creates the "past served visits" the smart feature needs — you do **not**
  have to serve people before showing it.
- Open every screen in the **same browser**. The admin pages use an httpOnly admin session
  cookie set at admin login; a brand-new browser must log in as admin first.

## Demo order (matches the team plan)

### 1. Caroline — Intro + Authentication + Database Persistence
- Open **Register** (`/html_files/home_page/register.html`), register a new user, then **Log in** (`/html_files/home_page/login.html`).
- Land on the **User Dashboard** — proves login works and the account was stored (UserCredentials/UserProfile).
- **Reload the page (F5)** — you stay logged in and the data is read back from SQLite, showing database-backed persistence.
- Say: *"Hi, I'm Caroline, and I'll show authentication and database persistence."*

### 2. Christina — User Queue + Smart Wait-Time
- Open **Join Queue** (`/html_files/user_page/join_queue.html`), select **Academic Advising**.
- Point at **Smart Estimate**: *"~20 min per person (based on 2 past served visits)"* and **Estimated Wait Time: ~40 minutes** — computed from real served history, not a fixed formula.
- Do the **location check**, fill the card fields, **Confirm and Join**.
- Show **Queue Status** (`/html_files/user_page/queue_status.html`) with position + wait.
- Say: *"Hi, I'm Christina, and I'll show the smart wait-time feature."*

### 3. Chen — History + Notifications + Smart Notification Timing
- In a new tab, log in as `alice@school.edu` / `password12`. Open the **notification bell**:
  *"You have been served! Thanks for waiting in the Academic Advising queue."* Click it to open
  **History** (`/html_files/user_page/history.html`) — only her own records (Served, 18 min).
  (`dave@school.edu` shows a Missed record, `erin@school.edu` a Left-Queue record.)
- **Live left-queue event:** in the tab of the user who joined in step 2, open **Queue Status** →
  **Leave Queue** → **Yes**. Their bell shows *"You are no longer in the Academic Advising queue."*
  and History shows **Left Queue**.
- **Smart notification timing:** as alice, join **Tutoring Services** (location 29.7210 / -95.3416).
  She is #3, about 8 minutes away, so the bell says right away *"It's almost your turn! You are #3 in
  the Tutoring Services queue, about 8 minutes left."* and Queue Status shows **Almost Ready**.
  Alerts go out when the smart wait time is 10 minutes or less (or at #2), so fast queues warn earlier.
- How it is logged: `routes/userQueue.js` (`takeOutOfQueue`) → `routes/history.js` (`recordEntry`) →
  `tables/NotificationHistory.js`; the bell text comes from `routes/notifications.js` (`historyMessage`).
- Say: *"Hi, I'm Chen, and I'll show notifications, participation history, and smart notification timing."*

### 4. Iluku — Admin Service + Queue Management
- **Log in as admin** (`admin@school.edu` / `password12`) — required; the admin APIs reject non-admin sessions.
- Open **Service Management** (`/html_files/admin_page/service_management.html`): create a service and edit it.
  The 3 built-in services cannot be renamed (the Location and Join pages use their names); change their duration or priority instead.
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
- The public "Now Serving" lobby screen (`/html_files/home_page/now_serving.html`) needs no login; the admin one needs the admin session.
- Restarting the server logs admins out (sessions are in-memory); log in as admin again.
