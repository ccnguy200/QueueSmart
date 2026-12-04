// Service Management Module
// Lets an administrator create, update, and list services (persisted in SQLite)
const express = require('express');
const router = express.Router();
const { Service, Queue, QueueEntry, NotificationHistory } = require('../tables');

// Longest service name and description we accept
const MAX_NAME_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 500;

// Largest queue size a service can have (people)
const MAX_QUEUE_SIZE = 200;

// The priority levels a service can have
const PRIORITY_LEVELS = ["Low", "Medium", "High"];

// The three starting services: the Location and Join pages (and location.js) know them by these names,
// so they keep their names (their other fields can still be changed)
const BUILT_IN_SERVICES = ["Academic Advising", "Financial Aid Office", "Tutoring Services"];

// Seed the three mock services if the table is empty (used on startup and in tests)
async function seedServices() {
    const count = await Service.count();
    if (count === 0) {
        const services = await Service.bulkCreate([
            { name: "Academic Advising", description: "Talk to an advisor about course selection.", date: "2026-10-26", time: "09:00", duration: 30, maxSize: 10, priority: "High", open: true },
            { name: "Financial Aid Office", description: "Help with FAFSA, scholarships, and aid questions.", date: "2026-11-26", time: "12:00", duration: 15, maxSize: 8, priority: "Medium", open: true },
            { name: "Tutoring Services", description: "One-on-one tutoring for selected courses.", date: "2026-11-05", time: "02:00", duration: 5, maxSize: 5, priority: "Low", open: true }
        ]);
        // Give every seeded service an open queue row
        for (let i = 0; i < services.length; i++) {
            await Queue.create({ serviceId: services[i].id, status: "open" });
        }
    }

    // A database made before queue rows existed: give each service its missing queue row
    const all = await Service.findAll();
    for (let i = 0; i < all.length; i++) {
        const queueRow = await Queue.findOne({ where: { serviceId: all[i].id } });
        if (queueRow === null) {
            let status = "open";
            if (all[i].open === false) {
                status = "closed";
            }
            await Queue.create({ serviceId: all[i].id, status: status });
        }
    }
}

// true if the text has < or > (it would be shown as HTML on the pages)
function hasHtml(text) {
    return String(text).indexOf("<") !== -1 || String(text).indexOf(">") !== -1;
}

// true if "YYYY-MM-DD" is a real day (no February 31)
function isRealDate(text) {
    const parts = String(text).trim().split("-");
    const day = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return day.getFullYear() === Number(parts[0]) && day.getMonth() === Number(parts[1]) - 1 && day.getDate() === Number(parts[2]);
}

// A service by the id in the URL, or null when there is no such service (or the id is not a number)
async function findServiceById(idText) {
    const id = Number(idText);
    if (!Number.isInteger(id)) {
        return null;
    }
    return Service.findByPk(id);
}

// true if another service already has this name (upper/lower case does not matter)
// exceptId: the service being edited, so it does not count itself
async function nameTaken(name, exceptId) {
    const services = await Service.findAll();
    for (let i = 0; i < services.length; i++) {
        if (services[i].id !== exceptId && services[i].name.trim().toLowerCase() === String(name).trim().toLowerCase()) {
            return true;
        }
    }
    return false;
}

// Check a service's fields
// Returns an error message, or "" if everything is fine
function checkService(name, description, date, time, duration, maxSize, priority) {
    if (name === undefined || name === null || String(name).trim() === "") {
        return "Service name is required.";
    }
    if (String(name).length > MAX_NAME_LENGTH) {
        return "Service name must be " + MAX_NAME_LENGTH + " characters or less.";
    }
    if (hasHtml(name)) {
        return "Service name cannot contain < or >.";
    }
    if (description === undefined || description === null || String(description).trim() === "") {
        return "Description is required.";
    }
    if (String(description).length > MAX_DESCRIPTION_LENGTH) {
        return "Description must be " + MAX_DESCRIPTION_LENGTH + " characters or less.";
    }
    if (hasHtml(description)) {
        return "Description cannot contain < or >.";
    }
    if (duration === undefined || duration === null || duration === "" || isNaN(Number(duration))) {
        return "Expected duration must be a number.";
    }
    if (Number(duration) < 1 || Number(duration) > 480) {
        return "Expected duration must be between 1 and 480 minutes.";
    }
    if (Math.floor(Number(duration)) !== Number(duration)) {
        return "Expected duration must be a whole number of minutes.";
    }
    if (maxSize === undefined || maxSize === null || maxSize === "" || isNaN(Number(maxSize))) {
        return "Max queue size must be a number.";
    }
    if (Number(maxSize) < 1 || Number(maxSize) > MAX_QUEUE_SIZE || Math.floor(Number(maxSize)) !== Number(maxSize)) {
        return "Max queue size must be a whole number between 1 and " + MAX_QUEUE_SIZE + ".";
    }
    if (PRIORITY_LEVELS.indexOf(priority) === -1) {
        return "Priority must be Low, Medium, or High.";
    }
    if (date === undefined || date === null || String(date).trim() === "") {
        return "Scheduled date is required.";
    }
    const datePattern = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
    if (!datePattern.test(String(date).trim()) || !isRealDate(date)) {
        return "Scheduled date must be YYYY-MM-DD.";
    }
    if (time === undefined || time === null || String(time).trim() === "") {
        return "Scheduled time is required.";
    }
    const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!timePattern.test(String(time).trim())) {
        return "Scheduled time must be HH:MM.";
    }
    return "";
}

// "1 person is" / "3 people are" (for the messages about people still waiting)
function peopleText(count) {
    if (count === 1) {
        return "1 person is";
    }
    return count + " people are";
}

// route: list every service
router.get('/', async function (req, res) {
    try {
        const services = await Service.findAll({ order: [['id', 'ASC']] });
        return res.json({ success: true, services: services });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: get a single service by id
router.get('/:id', async function (req, res) {
    try {
        const service = await findServiceById(req.params.id);
        if (service === null) {
            return res.status(404).json({ success: false, message: "Service not found." });
        }
        return res.json({ success: true, service: service });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: create a service
router.post('/', async function (req, res) {
    const name = req.body.name;
    const description = req.body.description;
    const date = req.body.date;
    const time = req.body.time;
    const duration = req.body.duration;
    const maxSize = req.body.maxSize;
    const priority = req.body.priority;

    const error = checkService(name, description, date, time, duration, maxSize, priority);
    if (error !== "") {
        return res.status(400).json({ success: false, message: error });
    }

    try {
        // Queues, history and the pages find a service by its name, so two services cannot share one
        if (await nameTaken(name, null)) {
            return res.status(400).json({ success: false, message: "A service with this name already exists." });
        }

        const service = await Service.create({
            name: String(name).trim(),
            description: String(description).trim(),
            date: String(date).trim(),
            time: String(time).trim(),
            duration: Number(duration),
            maxSize: Number(maxSize),
            priority: priority,
            open: true
        });
        // Every service gets its own queue row (starts open)
        await Queue.create({ serviceId: service.id, status: "open" });
        return res.status(201).json({ success: true, message: "Service created.", service: service });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: update a service
router.put('/:id', async function (req, res) {
    const name = req.body.name;
    const description = req.body.description;
    const date = req.body.date;
    const time = req.body.time;
    const duration = req.body.duration;
    const maxSize = req.body.maxSize;
    const priority = req.body.priority;

    const error = checkService(name, description, date, time, duration, maxSize, priority);
    if (error !== "") {
        return res.status(400).json({ success: false, message: error });
    }

    try {
        const service = await findServiceById(req.params.id);
        if (service === null) {
            return res.status(404).json({ success: false, message: "Service not found." });
        }
        if (await nameTaken(name, service.id)) {
            return res.status(400).json({ success: false, message: "A service with this name already exists." });
        }

        const oldName = service.name;
        const oldDuration = service.duration;

        // A new name: the pages and the people waiting know the service by its name,
        // so only services the admin added can be renamed, and only while nobody is waiting
        if (String(name).trim() !== oldName) {
            if (BUILT_IN_SERVICES.indexOf(oldName) !== -1) {
                return res.status(400).json({ success: false, message: oldName + " is a built-in service: the Location and Join pages use its name, so it cannot be renamed. You can change the other fields." });
            }
            const waiting = await QueueEntry.count({ where: { service: oldName, status: "waiting" } });
            if (waiting > 0) {
                return res.status(400).json({ success: false, message: peopleText(waiting) + " still waiting in this queue. Serve or remove them before renaming it." });
            }
        }

        service.name = String(name).trim();
        service.description = String(description).trim();
        service.date = String(date).trim();
        service.time = String(time).trim();
        service.duration = Number(duration);
        service.maxSize = Number(maxSize);
        service.priority = priority;
        await service.save();

        // The history is linked by the service name, so it moves to the new name (the smart wait time keeps its visits)
        if (oldName !== service.name) {
            await NotificationHistory.update({ service: service.name }, { where: { service: oldName } });
        }

        // A new duration: the people already waiting get their wait time again
        if (oldDuration !== service.duration) {
            // required here, not at the top, because routes/userQueue.js also requires this file
            const { recalculate } = require('./userQueue');
            await recalculate(service.name);
        }

        return res.json({ success: true, message: "Service updated.", service: service });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: delete a service
router.delete('/:id', async function (req, res) {
    try {
        const service = await findServiceById(req.params.id);
        if (service === null) {
            return res.status(404).json({ success: false, message: "Service not found." });
        }

        // Nobody can be left waiting in a queue that no longer exists
        const waiting = await QueueEntry.count({ where: { service: service.name, status: "waiting" } });
        if (waiting > 0) {
            return res.status(400).json({ success: false, message: peopleText(waiting) + " still waiting in this queue. Serve or remove them first." });
        }

        await Queue.destroy({ where: { serviceId: service.id } });
        await service.destroy();
        return res.json({ success: true, message: "Service deleted.", service: service });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: open a service's queue (lets users join again)
router.post('/:id/open', async function (req, res) {
    try {
        const service = await findServiceById(req.params.id);
        if (service === null) {
            return res.status(404).json({ success: false, message: "Service not found." });
        }
        service.open = true;
        await service.save();
        await Queue.update({ status: "open" }, { where: { serviceId: service.id } });
        return res.json({ success: true, message: "Service queue opened.", service: service });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

// route: close a service's queue (stops new users from joining)
router.post('/:id/close', async function (req, res) {
    try {
        const service = await findServiceById(req.params.id);
        if (service === null) {
            return res.status(404).json({ success: false, message: "Service not found." });
        }
        service.open = false;
        await service.save();
        await Queue.update({ status: "closed" }, { where: { serviceId: service.id } });
        return res.json({ success: true, message: "Service queue closed.", service: service });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Database error" });
    }
});

module.exports = {
    router: router,
    Service: Service,
    checkService: checkService,
    hasHtml: hasHtml,
    isRealDate: isRealDate,
    seedServices: seedServices,
    PRIORITY_LEVELS: PRIORITY_LEVELS,
    BUILT_IN_SERVICES: BUILT_IN_SERVICES
};
