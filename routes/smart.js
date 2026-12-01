// Smart Queue Assistant
// A simple, history-driven "smart" feature (no heavy ML):
//   - estimates the current wait from historical served times (not just a fixed formula)
//   - recommends an alternative service with a shorter wait
//   - suggests the least-busy time of day to join, from past activity
const express = require('express');
const router = express.Router();
const { Service, QueueEntry, NotificationHistory } = require('../tables');

// Average of the ACTUAL served wait times for one service (history outcome=Servеd).
// Returns null when there is no history yet.
async function historicalAvgWait(serviceName) {
    const rows = await NotificationHistory.findAll({
        where: { type: 'history', outcome: 'Served', service: serviceName }
    });
    if (rows.length === 0) {
        return null;
    }
    let total = 0;
    for (let i = 0; i < rows.length; i++) {
        total = total + (Number(rows[i].wait) || 0);
    }
    return Math.round(total / rows.length);
}

// The least-busy hour of day (0-23) from history + waiting entries, or null
async function bestHour(entries) {
    const hours = [];
    for (let i = 0; i < 24; i++) {
        hours.push(0);
    }
    let any = false;

    const history = await NotificationHistory.findAll({ where: { type: 'history' } });
    for (let i = 0; i < history.length; i++) {
        if (history[i].createdAt) {
            const h = new Date(history[i].createdAt).getHours();
            hours[h] = hours[h] + 1;
            any = true;
        }
    }
    for (let i = 0; i < entries.length; i++) {
        const t = entries[i].queueTime;
        if (t && String(t).indexOf(':') > 0) {
            const h = Number(String(t).split(':')[0]);
            if (h >= 0 && h < 24) {
                hours[h] = hours[h] + 1;
                any = true;
            }
        }
    }

    if (!any) {
        return null;
    }

    let best = 0;
    for (let h = 1; h < 24; h++) {
        if (hours[h] < hours[best]) {
            best = h;
        }
    }
    return best;
}

// GET /api/smart/assistant?service=Name
router.get('/assistant', async function (req, res) {
    const serviceName = String(req.query.service || '').trim();

    try {
        const services = await Service.findAll();
        const entries = await QueueEntry.findAll();

        // Build the "wait model" for every service
        const waits = {};
        for (let i = 0; i < services.length; i++) {
            const s = services[i];
            let waiting = 0;
            for (let j = 0; j < entries.length; j++) {
                if (entries[j].service === s.name && entries[j].status === 'waiting') {
                    waiting = waiting + 1;
                }
            }
            const avg = await historicalAvgWait(s.name);
            const perPerson = avg !== null ? avg : s.duration;
            waits[s.name] = {
                service: s.name,
                open: s.open !== false,
                waiting: waiting,
                perPerson: perPerson,
                avgWait: avg,
                currentWait: waiting * perPerson
            };
        }

        // Selected service (null if not provided / unknown)
        const selected = serviceName && waits[serviceName] ? waits[serviceName] : null;

        // Alternative open services that currently wait less than the selected one
        const alternatives = [];
        const names = Object.keys(waits);
        for (let i = 0; i < names.length; i++) {
            const w = waits[names[i]];
            if (!w.open) {
                continue;
            }
            if (selected && w.service === selected.service) {
                continue;
            }
            if (selected && w.currentWait >= selected.currentWait) {
                continue;
            }
            alternatives.push({ service: w.service, wait: w.currentWait, avgWait: w.avgWait, waiting: w.waiting });
        }
        alternatives.sort(function (a, b) { return a.wait - b.wait; });

        // Best time to join
        const hour = await bestHour(entries);
        const bestTime = hour === null ? null : String(hour).padStart(2, '0') + ':00';

        // Human-readable recommendation
        let recommendation = '';
        if (!selected) {
            recommendation = 'Select a service to get a smart estimate.';
        } else if (!selected.open) {
            recommendation = selected.service + ' is closed right now.';
        } else {
            recommendation = 'About ' + selected.currentWait + ' minutes estimated';
            if (selected.avgWait !== null) {
                recommendation = recommendation + ' (history averages ' + selected.avgWait + ' min per person)';
            } else {
                recommendation = recommendation + ' (based on the expected ' + selected.perPerson + ' min per person)';
            }
            recommendation = recommendation + '.';
            if (alternatives.length > 0) {
                recommendation = recommendation + ' ' + alternatives[0].service +
                    ' currently has a shorter wait (~' + alternatives[0].wait + ' min).';
            }
            if (bestTime !== null) {
                recommendation = recommendation + ' Historically, ' + bestTime + ' is the least busy time to join.';
            }
        }

        return res.json({
            success: true,
            service: serviceName || null,
            selected: selected,
            bestTime: bestTime,
            alternatives: alternatives,
            recommendation: recommendation
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Database error' });
    }
});

module.exports = {
    router: router,
    historicalAvgWait: historicalAvgWait,
    bestHour: bestHour
};
