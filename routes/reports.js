// Reporting Module (Administrator)
// Builds usage reports from persisted history (NotificationHistory) and live queues (QueueEntry).
// Supports optional filters (date range + service) and CSV export.
const express = require('express');
const router = express.Router();
const { NotificationHistory, QueueEntry, UserProfile } = require('../tables');

// Keep rows whose YYYY-MM-DD date is inside the optional range
function inRange(dateStr, start, end) {
    if (!dateStr) {
        return true;
    }
    if (start && dateStr < start) {
        return false;
    }
    if (end && dateStr > end) {
        return false;
    }
    return true;
}

// The YYYY-MM-DD date of a history record (falls back to createdAt)
function historyDate(h) {
    if (h.date) {
        return h.date;
    }
    if (h.createdAt) {
        return new Date(h.createdAt).toISOString().slice(0, 10);
    }
    return null;
}

// The YYYY-MM-DD date of a queue entry
function entryDate(e) {
    if (e.createdAt) {
        return new Date(e.createdAt).toISOString().slice(0, 10);
    }
    return null;
}

// Build the full report object for the given filters
async function buildReport(start, end, service) {
    const history = await NotificationHistory.findAll({
        where: { type: 'history' },
        order: [['createdAt', 'DESC']]
    });
    const entries = await QueueEntry.findAll();

    // Apply the filters
    const filtered = history.filter(function (h) {
        if (service && h.service !== service) {
            return false;
        }
        return inRange(historyDate(h), start, end);
    });
    const filteredEntries = entries.filter(function (e) {
        if (service && e.service !== service) {
            return false;
        }
        return inRange(entryDate(e), start, end);
    });

    // Overall totals
    let served = 0, missed = 0, left = 0, totalWait = 0;
    for (let i = 0; i < filtered.length; i++) {
        const h = filtered[i];
        if (h.outcome === 'Served') {
            served = served + 1;
            totalWait = totalWait + (Number(h.wait) || 0);
        } else if (h.outcome === 'Missed') {
            missed = missed + 1;
        } else if (h.outcome === 'Left Queue') {
            left = left + 1;
        }
    }

    let waiting = 0, canceled = 0;
    for (let i = 0; i < filteredEntries.length; i++) {
        if (filteredEntries[i].status === 'waiting') {
            waiting = waiting + 1;
        } else if (filteredEntries[i].status === 'Canceled') {
            canceled = canceled + 1;
        }
    }

    const avgWait = served > 0 ? Math.round(totalWait / served) : 0;

    // Per-service breakdown
    const byServiceMap = {};
    function ensureService(name) {
        if (!byServiceMap[name]) {
            byServiceMap[name] = {
                service: name,
                served: 0, missed: 0, left: 0, waiting: 0, canceled: 0, totalWait: 0
            };
        }
        return byServiceMap[name];
    }
    for (let i = 0; i < filtered.length; i++) {
        const h = filtered[i];
        if (!h.service) {
            continue;
        }
        const row = ensureService(h.service);
        if (h.outcome === 'Served') {
            row.served = row.served + 1;
            row.totalWait = row.totalWait + (Number(h.wait) || 0);
        } else if (h.outcome === 'Missed') {
            row.missed = row.missed + 1;
        } else if (h.outcome === 'Left Queue') {
            row.left = row.left + 1;
        }
    }
    for (let i = 0; i < filteredEntries.length; i++) {
        const e = filteredEntries[i];
        if (!e.service) {
            continue;
        }
        const row = ensureService(e.service);
        if (e.status === 'waiting') {
            row.waiting = row.waiting + 1;
        } else if (e.status === 'Canceled') {
            row.canceled = row.canceled + 1;
        }
    }
    const byService = Object.keys(byServiceMap).map(function (key) {
        const row = byServiceMap[key];
        row.avgWait = row.served > 0 ? Math.round(row.totalWait / row.served) : 0;
        return row;
    }).sort(function (a, b) { return b.served - a.served; });

    // Per-user participation (with full name from UserProfile when available)
    const profiles = await UserProfile.findAll();
    const nameByEmail = {};
    for (let i = 0; i < profiles.length; i++) {
        if (profiles[i].email) {
            nameByEmail[String(profiles[i].email).toLowerCase()] = profiles[i].fullName;
        }
    }

    const userMap = {};
    function ensureUser(name) {
        if (!userMap[name]) {
            userMap[name] = {
                userName: name,
                fullName: nameByEmail[String(name).toLowerCase()] || '',
                total: 0, served: 0, missed: 0, left: 0, waiting: 0, canceled: 0, totalWait: 0
            };
        }
        return userMap[name];
    }
    for (let i = 0; i < filtered.length; i++) {
        const h = filtered[i];
        if (!h.userName) {
            continue;
        }
        const u = ensureUser(h.userName);
        u.total = u.total + 1;
        if (h.outcome === 'Served') {
            u.served = u.served + 1;
            u.totalWait = u.totalWait + (Number(h.wait) || 0);
        } else if (h.outcome === 'Missed') {
            u.missed = u.missed + 1;
        } else if (h.outcome === 'Left Queue') {
            u.left = u.left + 1;
        }
    }
    // Include people who are currently waiting or canceled (current participation)
    for (let i = 0; i < filteredEntries.length; i++) {
        const e = filteredEntries[i];
        if (!e.userName) {
            continue;
        }
        const u = ensureUser(e.userName);
        u.total = u.total + 1;
        if (e.status === 'waiting') {
            u.waiting = u.waiting + 1;
        } else if (e.status === 'Canceled') {
            u.canceled = u.canceled + 1;
        }
    }
    const users = Object.keys(userMap).map(function (key) {
        const u = userMap[key];
        u.avgWait = u.served > 0 ? Math.round(u.totalWait / u.served) : 0;
        return u;
    }).sort(function (a, b) { return b.total - a.total; });

    return {
        filters: { start: start || null, end: end || null, service: service || null },
        summary: {
            served: served, missed: missed, left: left, waiting: waiting,
            canceled: canceled, totalRecords: filtered.length, avgWait: avgWait
        },
        byService: byService,
        users: users,
        history: filtered
    };
}

// Escape one CSV cell
function csvCell(value) {
    if (value === null || value === undefined) {
        return '';
    }
    const text = String(value);
    if (/[",\n\r]/.test(text)) {
        return '"' + text.replace(/"/g, '""') + '"';
    }
    return text;
}

// Turn a 2D array of cells into CSV text
function toCsv(rows) {
    const lines = [];
    for (let i = 0; i < rows.length; i++) {
        lines.push(rows[i].map(csvCell).join(','));
    }
    return lines.join('\n');
}

// route: report summary + per-service breakdown
// GET /api/reports/summary?start=YYYY-MM-DD&end=YYYY-MM-DD&service=Name
router.get('/summary', async function (req, res) {
    try {
        const report = await buildReport(req.query.start, req.query.end, req.query.service);
        return res.json({ success: true, filters: report.filters, summary: report.summary, byService: report.byService });
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Database error' });
    }
});

// route: per-user participation history
// GET /api/reports/users?start=&end=&service=
router.get('/users', async function (req, res) {
    try {
        const report = await buildReport(req.query.start, req.query.end, req.query.service);
        return res.json({ success: true, filters: report.filters, users: report.users });
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Database error' });
    }
});

// route: export a report as CSV
// GET /api/reports/export?type=summary|users|history&start=&end=&service=
router.get('/export', async function (req, res) {
    try {
        const report = await buildReport(req.query.start, req.query.end, req.query.service);
        const type = req.query.type || 'summary';

        let rows = [];
        if (type === 'users') {
            rows.push(['User', 'Full Name', 'Total', 'Served', 'Missed', 'Left', 'Waiting', 'Canceled', 'Avg Wait (min)']);
            for (let i = 0; i < report.users.length; i++) {
                const u = report.users[i];
                rows.push([u.userName, u.fullName, u.total, u.served, u.missed, u.left, u.waiting, u.canceled, u.avgWait]);
            }
        } else if (type === 'history') {
            rows.push(['Date', 'User', 'Service', 'Outcome', 'Wait (min)']);
            for (let i = 0; i < report.history.length; i++) {
                const h = report.history[i];
                rows.push([historyDate(h), h.userName, h.service, h.outcome, h.wait]);
            }
        } else {
            rows.push(['Service', 'Served', 'Missed', 'Left', 'Waiting', 'Canceled', 'Avg Wait (min)']);
            for (let i = 0; i < report.byService.length; i++) {
                const s = report.byService[i];
                rows.push([s.service, s.served, s.missed, s.left, s.waiting, s.canceled, s.avgWait]);
            }
            rows.push(['TOTAL', report.summary.served, report.summary.missed, report.summary.left,
                report.summary.waiting, report.summary.canceled, report.summary.avgWait]);
        }

        const csv = toCsv(rows);
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename="queuesmart-' + type + '-report.csv"');
        return res.send(csv);
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Database error' });
    }
});

module.exports = {
    router: router,
    buildReport: buildReport,
    toCsv: toCsv
};
