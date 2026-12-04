// Queue Management Module (Admin side)
// Lets an administrator view the queue, serve the next user, and reorder users
// (persisted in SQLite via the QueueEntry table)
const express = require('express');
const router = express.Router();

const { Service, QueueEntry } = require('../tables');
const { takeOutOfQueue, moveEntry } = require('./userQueue');
const notifications = require('./notifications');

// Higher number = higher priority (used when deciding who to serve next)
const PRIORITY_ORDER = { "High": 3, "Medium": 2, "Low": 1 };

// A service's priority by name (defaults to Medium)
async function priorityOf(serviceName) {
    const service = await Service.findOne({ where: { name: serviceName } });
    return service ? service.priority : "Medium";
}

// The first waiting entry for a service (arrival order), or null
async function frontEntryOf(service) {
    const entries = await QueueEntry.findAll({
        where: { service: service, status: "waiting" },
        order: [['position', 'ASC'], ['createdAt', 'ASC']]
    });
    return entries.length > 0 ? entries[0] : null;
}

// Decide which service to serve next
// If requestedService is given, use it. Otherwise pick the highest-priority
// service that has someone waiting.
async function nextServiceToServe(requestedService) {
    if (requestedService) {
        return requestedService;
    }

    const entries = await QueueEntry.findAll({ where: { status: "waiting" } });

    let bestService = null;
    let bestPriority = 0;
    const seen = [];

    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (seen.indexOf(entry.service) !== -1) {
            continue;
        }
        seen.push(entry.service);

        const priority = PRIORITY_ORDER[await priorityOf(entry.service)] || 2;
        if (priority > bestPriority) {
            bestPriority = priority;
            bestService = entry.service;
        }
    }

    return bestService;
}

// route: view the current queue
router.get('/', async function (req, res) {
    try {
        const queue = await QueueEntry.findAll();
        return res.json({ success: true, queue: queue });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: serve the next user
// Optional body.service: serve that service's front; otherwise the highest-priority one
router.post('/serve', async function (req, res) {
    try {
        const service = await nextServiceToServe(req.body.service);
        if (service === null) {
            return res.status(404).json({ success: false, message: "No one is waiting in the queue." });
        }

        const entry = await frontEntryOf(service);
        if (entry === null) {
            return res.status(404).json({ success: false, message: "No one is waiting in the queue." });
        }

        // Remove them, record "Served" with the real minutes waited, update everyone behind
        await takeOutOfQueue(entry, "Served");

        return res.json({
            success: true,
            message: entry.userName + " has been served.",
            user: entry
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: mark the next user as a no-show (they are removed and counted as "Missed")
// Optional body.queueId: the person the admin confirmed on the page (so nobody else is marked if the queue changed)
router.post('/no-show', async function (req, res) {
    try {
        let entry = null;
        if (req.body.queueId) {
            entry = await QueueEntry.findByPk(req.body.queueId);
            if (entry === null) {
                return res.status(404).json({ success: false, message: "This person is no longer in the queue." });
            }
        } else {
            const service = await nextServiceToServe(req.body.service);
            if (service === null) {
                return res.status(404).json({ success: false, message: "No one is waiting in the queue." });
            }

            entry = await frontEntryOf(service);
            if (entry === null) {
                return res.status(404).json({ success: false, message: "No one is waiting in the queue." });
            }
        }

        // Remove them, record "Missed" with the real minutes waited, update everyone behind
        await takeOutOfQueue(entry, "Missed");

        return res.json({
            success: true,
            message: entry.userName + " was marked as a no-show.",
            user: entry
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: reorder a user up or down within their service's queue
// Body: { queueId, direction } where direction is "up" or "down"
router.post('/reorder', async function (req, res) {
    const queueId = req.body.queueId;
    const direction = req.body.direction;

    if (!queueId) {
        return res.status(400).json({ success: false, message: "Queue ID is required." });
    }
    if (direction !== "up" && direction !== "down") {
        return res.status(400).json({ success: false, message: "Direction must be 'up' or 'down'." });
    }

    try {
        const entry = await QueueEntry.findByPk(queueId);
        if (entry === null) {
            return res.status(404).json({ success: false, message: "Entry was not found." });
        }

        // Swap with the person in front or behind (the same swap as a student's "running late"),
        // then everyone gets their new wait time and "almost your turn" if they are now near the front
        const moved = await moveEntry(entry, direction);
        if (!moved) {
            return res.status(400).json({ success: false, message: "Cannot move further in that direction." });
        }

        return res.json({ success: true, message: "Queue reordered." });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: remove a user from the queue by id (any position)
router.delete('/:id', async function (req, res) {
    const queueId = req.params.id;

    try {
        const entry = await QueueEntry.findByPk(queueId);
        if (entry === null) {
            return res.status(404).json({ success: false, message: "Entry was not found." });
        }

        // Remove them, record "Left Queue" with the real minutes waited, update everyone behind
        await takeOutOfQueue(entry, "Left Queue");

        return res.json({ success: true, message: entry.userName + " was removed from the queue.", user: entry });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: call the front person again (they get a new "it's your turn" notification and banner)
// Body: { queueId }
router.post('/call-again', async function (req, res) {
    const queueId = req.body.queueId;

    if (!queueId) {
        return res.status(400).json({ success: false, message: "Queue ID is required." });
    }

    try {
        const entry = await QueueEntry.findByPk(queueId);
        if (entry === null) {
            return res.status(404).json({ success: false, message: "This person is no longer in the queue." });
        }

        await notifications.addNotification(entry.userName, "almost", "The " + entry.service + " desk is calling you again. Please go there now.", entry.id);

        return res.json({ success: true, message: entry.userName + " has been called again." });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// *** CALENDAR FUNCTIONALITY --- BEGIN *** (the admin calendar shows each service's scheduled date and time)

// Built from the Service table every time, so new, edited and deleted services always show correctly
// (and nothing is lost when the server restarts)
router.get('/appointments', async function (req, res) {
    try {
        const services = await Service.findAll({ order: [['id', 'ASC']] });
        const appointments = [];
        for (let i = 0; i < services.length; i++) {
            appointments.push({
                id: "service" + services[i].id,
                date: services[i].date,
                time: services[i].time,
                title: services[i].name,
                service: services[i].name
            });
        }
        return res.json({ success: true, appointments: appointments });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// *** CALENDAR FUNCTIONALITY --- END ***

module.exports = {
    router: router,
    priorityOf: priorityOf,
    nextServiceToServe: nextServiceToServe,
    PRIORITY_ORDER: PRIORITY_ORDER
};
