// Added export
const express = require('express');
const router = express.Router();
const notifications = require('./notifications');
const { isServiceOpen } = require('./services');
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

    // stop new joins when the service queue is closed
    if (typeof isServiceOpen === 'function' && !(await isServiceOpen(service))) {
        return res.status(400).json({
            success: false,
            message: "This service queue is currently closed."
        });
    }

    try {
        // determine estimated duration for service using historical data
        const smartEstimate = await getSmartWaitTimeFeature(service);
        const duration = smartEstimate.duration;

        // count num people curr in specific service queue
        const waitingCount = await QueueEntry.count({
            where: { service: service, status: "waiting" }
        });

        // update user's position based on curr wait count
        const position = waitingCount + 1;

        // determine estimated wait time 
        const estimatedWaitTime = (position - 1) * duration;

        // Link this entry to the service's queue row and the user's account (foreign keys)
        let queueId = null;
        let userId = null;
        try {
            const svc = await Service.findOne({ where: { name: service } });
            if (svc) {
                const q = await Queue.findOne({ where: { serviceId: svc.id } });
                if (q) queueId = q.id;
            }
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

        const removedService = entry.service;
        await entry.destroy();

        // update position + wait time for everyone still waiting in the same service
        const remainingWaiting = await QueueEntry.findAll({
            where: { service: removedService, status: "waiting" },
            order: [['createdAt', 'ASC']]
        });

        const smartEstimate = await getSmartWaitTimeFeature(removedService);
        const duration = smartEstimate.duration;
        for (let k = 0; k < remainingWaiting.length; k++) {
            const newPos = k + 1;
            remainingWaiting[k].position = newPos;
            remainingWaiting[k].estimatedWaitTime = (newPos - 1) * duration;
            await remainingWaiting[k].save();
        }

        // send notifications: anyone who is now close to being served
        if (notifications && typeof notifications.checkQueue === 'function') {
            const activeQueue = await QueueEntry.findAll();
            notifications.checkQueue(activeQueue);
        }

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
// will set target appt status as 'canceled'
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

        entry.status = "Canceled";
        await entry.save();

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

// export router + service_Durations + getSmartWaitTimeFeature to give access to unit tests and server.js
module.exports = { router, service_Durations, getSmartWaitTimeFeature };
