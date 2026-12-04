// Added export
const express = require('express');
const router = express.Router();
const notifications = require('./notifications');
const history = require('./history');
const { hasHtml, isRealDate } = require('./services');
const { checkCard } = require('./cardCheck');
const { QueueEntry, Service, Queue, UserCredentials, NotificationHistory } = require('../tables');

// wait-time estimation logic
// rule based: position * expected duration
// will also serve as baseline durations if no history exists
const service_Durations = {
    "Academic Advising": 30,
    "Financial Aid Office": 24,
    "Tutoring Services": 5
};

// smart wait time feature: will use historial data to improve expected duration
async function getSmartWaitTimeFeature(serviceName) {
    // will deafault to 15 then check service table (if present)
    let baseDuration = service_Durations[serviceName] || 15;
    try {
        if (Service && typeof Service.findOne === 'function') {
            const serviceRecord = await Service.findOne({
                where: { name: serviceName }
            });
            const dbDuration = Number(serviceRecord && (serviceRecord.duration || serviceRecord.expectedDuration));
            if (Number.isFinite(dbDuration) && dbDuration > 0) {
                baseDuration = dbDuration;
            }
        }
    } catch (e) {
        // non-fatal: keep fallback baseDuration
    }

    // add all recent historical data (served entries) for allocated service
    let pastEntries = [];
    try {
        pastEntries = await QueueEntry.findAll({
            where: { service: serviceName, status: "served" },
            order: [['updatedAt', 'DESC']],
            limit: 20
        });
    } catch (e) {
        // non-fatal: fall back to baseline duration
    }

    // If there are no served QueueEntry rows, use the persisted served history.
    // (In normal use a served entry is removed from QueueEntry and recorded in NotificationHistory.)
    if (!pastEntries || pastEntries.length === 0) {
        let servedHistory = [];
        try {
            servedHistory = await NotificationHistory.findAll({
                where: { type: "history", outcome: "Served", service: serviceName }
            });
        } catch (e) {
            // non-fatal: fall back to the baseline duration
        }

        if (servedHistory.length > 0) {
            let total = 0;
            for (let i = 0; i < servedHistory.length; i++) {
                total = total + (Number(servedHistory[i].wait) || 0);
            }
            const historicalAvg = total / servedHistory.length;
            const actualBlended = Math.max(1, Math.round(historicalAvg * 0.7 + baseDuration * 0.3));
            return {
                duration: actualBlended,
                source: "historical_actuals",
                sampleSize: servedHistory.length
            };
        }

        // if no historical data exists, return baseline duration
        return {
            duration: baseDuration,
            source: "baseline",
            sampleSize: 0
        };
    }

    // use actual duration if exist on entries, otherwise use an adjustment from historical data
    const recordedDurations = pastEntries
        .map((entry) => Number(entry.actualDuration || entry.durationMinutes || entry.serviceDuration))
        .filter((val) => Number.isFinite(val) && val > 0);

    let historicalAvg = baseDuration;
    if (recordedDurations.length > 0) {
        const total = recordedDurations.reduce((sum, val) => sum + val, 0);
        historicalAvg = total / recordedDurations.length;
    }
    else {
        // will use trend adjusyment (up to additonal 25%) based on the recent served entries
        const loadFactor = Math.min(1 + pastEntries.length * 0.02, 1.25);
        historicalAvg = baseDuration * loadFactor;
    }

    // will blend avg with baseline duration and round to the nearest minute
    const blendedDuration = Math.max(1, Math.round(historicalAvg * 0.7 + baseDuration * 0.3));

    return {
        duration: blendedDuration,
        source: recordedDurations.length > 0 ? "historical_actuals" : "historical_trend",
        sampleSize: pastEntries.length
    };
}

// will renumber everyone still waiting in a service (keeping their order), give them the smart wait time,
// and send "almost your turn" to whoever is now near the front
// every change to a queue (leave, cancel, serve, no-show, remove, move up/down, running late) ends here,
// so none of them can forget a step
async function recalculate(service) {
    const entries = await QueueEntry.findAll({
        where: { service: service, status: "waiting" },
        order: [['position', 'ASC'], ['createdAt', 'ASC']]
    });

    const smartEstimate = await getSmartWaitTimeFeature(service);
    const duration = smartEstimate.duration;
    for (let i = 0; i < entries.length; i++) {
        entries[i].position = i + 1;
        entries[i].estimatedWaitTime = i * duration;
        await entries[i].save();
    }

    // only this service changed, so only its people can need an "almost your turn" alert now
    await notifications.checkQueue(entries);
}

// will take an entry out of its queue: remove it, save a history record with the real minutes waited,
// then renumber the rest (outcome: "Served", "Missed" or "Left Queue")
async function takeOutOfQueue(entry, outcome) {
    const service = entry.service;
    const waitMinutes = Math.max(0, Math.round((Date.now() - new Date(entry.createdAt).getTime()) / 60000));
    await entry.destroy();
    await history.recordEntry(entry.userName, service, outcome, waitMinutes);
    await recalculate(service);
}

// will swap a waiting entry with the person in front of it ("up") or behind it ("down"), then renumber the queue
// returns false when there is nobody to swap with
async function moveEntry(entry, direction) {
    const siblings = await QueueEntry.findAll({
        where: { service: entry.service, status: "waiting" },
        order: [['position', 'ASC'], ['createdAt', 'ASC']]
    });

    let index = -1;
    for (let i = 0; i < siblings.length; i++) {
        if (siblings[i].id === entry.id) {
            index = i;
        }
    }

    let target = index + 1;
    if (direction === "up") {
        target = index - 1;
    }
    if (index === -1 || target < 0 || target >= siblings.length) {
        return false;
    }

    const tempPos = siblings[index].position;
    siblings[index].position = siblings[target].position;
    siblings[target].position = tempPos;
    await siblings[index].save();
    await siblings[target].save();

    await recalculate(entry.service);
    return true;
}

// will check the format of a join request: names, date, time and card (the same format rules as the Join Queue page,
// so a direct request cannot skip them)
// returns an error message, or "" if everything is fine
function checkJoin(body) {
    const names = [body.userName, body.service, body.cardName];
    for (let i = 0; i < names.length; i++) {
        if (names[i] !== undefined && names[i] !== null) {
            if (typeof names[i] !== "string" || names[i].length > 100) {
                return "Names must be text of 100 characters or less.";
            }
            if (hasHtml(names[i])) {
                return "Names cannot contain < or >.";
            }
        }
    }

    if (String(body.cardName).trim().length < 2) {
        return "Cardholder Name must be at least 2 characters.";
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.queueDate)) || !isRealDate(body.queueDate)) {
        return "Date must be YYYY-MM-DD.";
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(body.queueTime))) {
        return "Time must be HH:MM.";
    }

    return checkCard(body.cardNumber, body.expDate, body.cvv);
}

// check if API is working, will also return curr queue items
router.get('/', async (req, res) => {
    try {
        const activeQueue = await QueueEntry.findAll({ order: [['position', 'ASC'], ['createdAt', 'ASC']] });
        res.json({ message: "Queue API is working", queue: activeQueue });
    } catch (err) {
        res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: joining queue
// will add user to specified service queue, dtermine their position, and calculate the estimated wait time
router.post('/join', async (req, res) => {
    // extraxt data sent in fron front-end
    const { userName, service, queueDate, queueTime, cardName, cardNumber, expDate, cvv } = req.body;

    // verify all required inputs were given
    if (!service || !queueDate || !queueTime || !cardName || !cardNumber || !expDate || !cvv) {
        return res.status(400).json({ 
            success: false, 
            message: "Missing required fields." 
        });
    }

    // check the values (card, date, time, names)
    const joinError = checkJoin(req.body);
    if (joinError !== "") {
        return res.status(400).json({
            success: false,
            message: joinError
        });
    }

    try {
        // the service must exist and be open
        const svc = await Service.findOne({ where: { name: service } });
        if (svc === null) {
            return res.status(400).json({
                success: false,
                message: "This service does not exist."
            });
        }
        if (svc.open === false) {
            return res.status(400).json({
                success: false,
                message: "This queue is closed right now."
            });
        }

        // count num people curr in specific service queue
        const waitingCount = await QueueEntry.count({
            where: { service: service, status: "waiting" }
        });

        // stop new joins when the queue is full
        if (waitingCount >= svc.maxSize) {
            return res.status(400).json({
                success: false,
                message: "This queue is full. Please try again later."
            });
        }

        // one place per person in a queue
        const alreadyWaiting = await QueueEntry.findOne({
            where: { userName: userName || "Unknown", service: service, status: "waiting" }
        });
        if (alreadyWaiting !== null) {
            return res.status(409).json({
                success: false,
                message: "You are already in this queue."
            });
        }

        // determine estimated duration for service using historical data
        const smartEstimate = await getSmartWaitTimeFeature(service);
        const duration = smartEstimate.duration;

        // update user's position based on curr wait count
        const position = waitingCount + 1;

        // determine estimated wait time 
        const estimatedWaitTime = (position - 1) * duration;

        // Link this entry to the service's queue row and the user's account (foreign keys)
        let queueId = null;
        let userId = null;
        try {
            const q = await Queue.findOne({ where: { serviceId: svc.id } });
            if (q) queueId = q.id;
            const account = await UserCredentials.findOne({ where: { email: String(userName || "").toLowerCase().trim() } });
            if (account) userId = account.id;
        } catch (e) {
            // non-fatal: the queue entry is still created below
        }

        // create new user entry to add into queue
        const userEntry = await QueueEntry.create({
            userName: userName || "Unknown",
            service: service,
            queueDate: queueDate,
            queueTime: queueTime,
            position: position,
            estimatedWaitTime: estimatedWaitTime,
            status: "waiting",
            queueId: queueId,
            userId: userId
        });

        // send notifications: user joined the queue + anyone close to being served
        if (notifications) {
            const activeQueue = await QueueEntry.findAll();
            if (typeof notifications.notifyJoined === 'function') await notifications.notifyJoined(userEntry);
            if (typeof notifications.checkQueue === 'function') await notifications.checkQueue(activeQueue);
        }

        // return response once created along w/ updated queue data and historical estimation info
        return res.status(201).json({
            success: true,
            message: "Successfully joined queue.",
            data: userEntry,
            waitTimeMeta: {
                smartDurationMinutes: duration,
                estimationSource: smartEstimate.source,
                historicalSampleSize: smartEstimate.sampleSize
            }
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: leaving queue
// will remove user from queue if user decides to cancel and leave spot
router.post('/leave', async (req, res) => {
    // extraxt queue id
    const { queueId } = req.body;

    // check to see if queue id was provided
    if (!queueId) {
        return res.status(400).json({
            success: false,
            message: "Queue ID is required."
        });
    }

    try {
        const entry = await QueueEntry.findByPk(queueId);
        if (!entry) {
            return res.status(404).json({ 
                success: false, 
                message: "Entry was not found." 
            });
        }

        // remove the entry, keep a "Left Queue" history record, and update everyone still waiting
        await takeOutOfQueue(entry, "Left Queue");

        return res.status(200).json({
            success: true,
            message: "Left queue successfully.",
            data: entry
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: get queue status
// will retrive all active queue entries
router.get('/status', async (req, res) => {
    try {
        const activeQueue = await QueueEntry.findAll({ order: [['position', 'ASC'], ['createdAt', 'ASC']] });
        return res.status(200).json({ 
            success: true, 
            queue: activeQueue 
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: smart wait-time estimate for a service (history-based)
// GET /api/queue/smart-estimate?service=Name
router.get('/smart-estimate', async function (req, res) {
    const service = String(req.query.service || "").trim();
    if (!service) {
        return res.status(400).json({ success: false, message: "Service is required." });
    }

    try {
        const estimate = await getSmartWaitTimeFeature(service);
        const waiting = await QueueEntry.count({ where: { service: service, status: "waiting" } });
        return res.json({
            success: true,
            service: service,
            durationMinutes: estimate.duration,
            source: estimate.source,
            sampleSize: estimate.sampleSize,
            waiting: waiting,
            estimatedWait: waiting * estimate.duration
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: reschedule an appointment
// will update date and time for an existing appt
router.put('/reschedule', async (req, res) => {
    // extract queueId for target, newDate, and newTime from request
    const { queueId, newDate, newTime } = req.body;

    // check to see if queueId, newDate, and newTime were provided
    if (!queueId || !newDate || !newTime) {
        return res.status(400).json({
            success: false,
            message: "Missing required information to reschedule."
        });
    }

    // check to see if the new date and time look right (same rules as joining)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(newDate)) || !isRealDate(newDate) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(newTime))) {
        return res.status(400).json({
            success: false,
            message: "Date must be YYYY-MM-DD and time must be HH:MM."
        });
    }

    try {
        const entry = await QueueEntry.findByPk(queueId);
        if (!entry) {
            return res.status(404).json({
                success: false,
                message: "Entry was not found."
            });
        }

        entry.queueDate = newDate;
        entry.queueTime = newTime;
        await entry.save();

        // return message after appt rescheduled successfully
        return res.status(200).json({
            success: true,
            message: "Appointment was rescheduled successfully.",
            data: entry
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: cancel an appointment
// will take the appointment out of the queue, the same as leaving (history record + everyone behind moves up)
router.put('/cancel', async (req, res) => {
    // extract queue id
    const { queueId } = req.body;

    // check to see if queue id was provided
    if (!queueId) {
        return res.status(400).json({
            success: false,
            message: "Missing Queue ID to cancel Appointment."
        });
    }

    try {
        const entry = await QueueEntry.findByPk(queueId);
        if (!entry) {
            return res.status(404).json({
                success: false,
                message: "Entry was not found."
            });
        }

        await takeOutOfQueue(entry, "Left Queue");

        // return message after appt canceled successfully
        return res.status(200).json({
            success: true,
            message: "Appointment was canceled successfully.",
            data: entry
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: running late
// will move the user back one spot (they swap places with the person behind them)
router.post('/late', async (req, res) => {
    // extract queue id
    const { queueId } = req.body;

    // check to see if queue id was provided
    if (!queueId) {
        return res.status(400).json({
            success: false,
            message: "Queue ID is required."
        });
    }

    try {
        const entry = await QueueEntry.findByPk(queueId);
        if (!entry) {
            return res.status(404).json({
                success: false,
                message: "Entry was not found."
            });
        }

        const moved = await moveEntry(entry, "down");
        if (!moved) {
            return res.status(400).json({
                success: false,
                message: "Nobody is behind you, so you cannot move back."
            });
        }

        const updated = await QueueEntry.findByPk(queueId);
        return res.status(200).json({
            success: true,
            message: "You moved back one spot.",
            data: updated
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: check in at the location
// will mark the user as here, so staff can see it in Queue Management
router.post('/check-in', async (req, res) => {
    // extract queue id
    const { queueId } = req.body;

    // check to see if queue id was provided
    if (!queueId) {
        return res.status(400).json({
            success: false,
            message: "Queue ID is required."
        });
    }

    try {
        const entry = await QueueEntry.findByPk(queueId);
        if (!entry) {
            return res.status(404).json({
                success: false,
                message: "Entry was not found."
            });
        }

        entry.checkedIn = true;
        await entry.save();

        return res.status(200).json({
            success: true,
            message: "You are checked in.",
            data: entry
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// export router + service_Durations + getSmartWaitTimeFeature + the shared queue helpers
// (admin routes and services use the same recalculate / takeOutOfQueue / moveEntry, so every queue change works the same way)
module.exports = { router, service_Durations, getSmartWaitTimeFeature, recalculate, takeOutOfQueue, moveEntry };
