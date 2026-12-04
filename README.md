# QueueSmart
## Software Design Project - Team 28

## Technology Used: HTML/CSS/JavaScript · Node.js + Express · SQLite (Sequelize)

* **Team Members:**
  * Caroline Jensen
  * Olamide Iluku
  * Jinjian Chen
  * Christina Nguyen

## How to Run

1. Install [Node.js](https://nodejs.org/)
2. In the project folder, install the packages (only needed the first time):
   ```
   npm install
   ```
3. (Optional) Load demo data — an admin, sample users, history, and a few waiting people:
   ```
   npm run seed-demo
   ```
4. Start the server:
   ```
   npm start
   ```
5. Open **http://localhost:3000/** in the browser. The pages and the API both come from this server, so don't open the HTML files by double-clicking them (the API calls won't work that way). After seeding, the admin login is `admin@school.edu` / `password12`.

To run the unit tests with the coverage report:
```
npm test
```

## Project structure

```
QueueSmart/
├── server.js              # Express app: serves the front end and mounts the API
├── package.json           # scripts: start / test / seed-demo / reset-db
├── styles.css, index.html # global stylesheet + home page
├── configuration/         # database connection + admin session store
├── tables/                # Sequelize models (6 tables) + associations (index.js)
├── routes/                # one router per module (auth, queue, admin, services, reports, ...)
├── javascript_files/      # shared front-end scripts (auth, guard, popup, bell, location)
├── html_files/            # all pages, grouped by audience
│   ├── home_page/         #   login, register, now-serving
│   ├── user_page/         #   dashboard, join queue, status, history, calendar, location
│   └── admin_page/        #   dashboard, services, queue, reports, calendar, now-serving
├── images/                # logo and images
├── scripts/               # seed-demo.js (demo data) + resetDb.js
├── tests/                 # Jest unit tests
├── docs/                  # ERD, demo runbook, submission write-up
└── reports/               # example generated report (CSV) + explanation
```

- **Database design (ERD):** [`docs/ERD.md`](docs/ERD.md) — entity-relationship diagram + relationships.
- **Demo script:** [`docs/DEMO_RUNBOOK.md`](docs/DEMO_RUNBOOK.md)
- **Submission write-up:** [`docs/FINAL_PROJECT_SUBMISSION.md`](docs/FINAL_PROJECT_SUBMISSION.md)
- **Example report:** [`reports/REPORT_EXAMPLE.md`](reports/REPORT_EXAMPLE.md)

## API Endpoints

The backend exposes these endpoints (data is saved in SQLite in queueSmart.sqlite, so it stays after a restart; `npm run reset-db` starts over with an empty database and the 3 starting services, and `npm run seed-demo` fills it with the demo data). The admin routes need an admin login (a session from the server):

### Authentication
- `POST /api/auth/login` — log in and get the user's role
- `POST /api/auth/register` — register a new user (or admin) with validation
- `GET /api/auth/profile?email=...` — the user's profile and role (guard.js uses it to send each account to the right pages)

### Queue Management (User)
- `GET /api/queue` — check the API is up and see the current queue
- `POST /api/queue/join` — join a queue for a service
- `POST /api/queue/leave` — leave a queue by queue id
- `GET /api/queue/status` — get every active queue entry
- `GET /api/queue/smart-estimate?service=...` — the smart wait-time estimate before joining (minutes per person from served history, and the wait for the next person to join)
- `PUT /api/queue/reschedule` / `PUT /api/queue/cancel` — change or cancel an appointment (cancel leaves the queue)
- `POST /api/queue/late` — running late: swap places with the person behind (`queueId`)
- `POST /api/queue/check-in` — check in at the building, shown to staff in Queue Management (`queueId`)

### Queue Management (Admin)
- `GET /api/admin/queue` — view the current queue
- `POST /api/admin/queue/serve` — serve the next user (priority + arrival order)
- `POST /api/admin/queue/reorder` — move a user up or down (`queueId`, `direction`)
- `POST /api/admin/queue/no-show` — mark a no-show (the next user, or `queueId`)
- `POST /api/admin/queue/call-again` — notify the front user again (`queueId`)
- `GET /api/admin/queue/appointments` — each service's scheduled date and time (Admin Calendar)

### Service Management
- `GET /api/services` — list every service
- `GET /api/services/:id` — get one service
- `POST /api/services` — create a service (name, description, date, time, duration, maxSize, priority)
- `PUT /api/services/:id` — update a service
- `DELETE /api/services/:id` — delete a service
- `POST /api/services/:id/open` — open a service queue
- `POST /api/services/:id/close` — close a service queue (stops new joins)

### Notifications
- `GET /api/notifications?userName=...` — get a user's notifications (joined, almost your turn, and served / missed / left-queue records)
- "Almost your turn" is sent when the smart wait time is 10 minutes or less, or at #2 (and again at #1)

### History
- `GET /api/history` — list queue history (optional `userName`, `outcome` and `date` (YYYY-MM-DD) filters)

### Health
- `GET /api/health` — check the server is running

