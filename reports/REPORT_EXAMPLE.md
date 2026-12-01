# QueueSmart — Report Generation Example

This folder contains example reports produced by the QueueSmart Reporting module
(administrator feature).

## Files
- `sample_report.csv` — summary report (per-service activity + totals)
- `sample_users.csv`  — per-user participation report

## How the reports were generated
1. Start the server: `npm start`
2. An administrator opens **Reports** (`/second/reports.html`), optionally sets
   filters (start date, end date, service), and clicks **Generate Report**.
3. Export to CSV with one of the buttons, or call the API directly:
   - `GET /api/reports/export?type=summary`
   - `GET /api/reports/export?type=users`
   - `GET /api/reports/export?type=history`
   - Optional filters: `&start=YYYY-MM-DD&end=YYYY-MM-DD&service=Name`

The two sample files here were produced from those endpoints against seeded demo data.

## What the summary report includes
| Column | Meaning |
|---|---|
| Service | The service name |
| Served | People served (history records with outcome `Served`) |
| Missed | No-shows (outcome `Missed`) |
| Left | People who left the queue (outcome `Left Queue`) |
| Waiting | People currently waiting in the queue |
| Canceled | People who canceled |
| Avg Wait (min) | Mean actual wait over served people |
| TOTAL | Summary totals for all services |

## What the users report includes
| Column | Meaning |
|---|---|
| User | The user's login (email) |
| Full Name | From the UserProfile table (blank for unregistered guests) |
| Total | Number of participation records |
| Served / Missed / Left | History outcomes |
| Waiting / Canceled | Current queue state |
| Avg Wait (min) | Mean wait over served records |

The **history** export lists every individual record (date, user, service, outcome, wait).

## How the numbers are produced
- `served` = count of `NotificationHistory` rows where `type = "history"` and `outcome = "Served"`
- `avg wait` = mean of the `wait` column over served rows
- `waiting` / `canceled` = current `QueueEntry` rows by `status`
- Per-user rows aggregate both past history and current queue entries

## Who can access it
The Reporting module is an administrator screen. It is linked from the admin
navigation (Reports) and lives at `/second/reports.html`; it calls the admin
`/api/reports/*` endpoints.
