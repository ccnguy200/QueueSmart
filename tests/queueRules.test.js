// Unit tests for the queue rules that every page and API call share:
// joining checks, leaving / cancelling / running late / check-in, the admin queue actions,
// service changes, history by day, JSON errors, and registration checks
const request = require('supertest');
const app = require('../server');
// a logged-in admin (the admin routes need a real admin session)
const agent = request.agent(app);
const { sequelize, QueueEntry, NotificationHistory, Service, Queue, UserCredentials } = require('../tables');
const { seedServices } = require('../routes/services');
const history = require('../routes/history');

// A valid join request (the values can be changed in each test)
function joinRequest(userName, service) {
    return {
        userName: userName,
        service: service,
        queueDate: "2026-12-01",
        queueTime: "10:30",
        cardName: "Test User",
        cardNumber: "1234123412341234",
        expDate: "12/99",
        cvv: "123"
    };
}

// Join through the API and return the new queue entry
async function join(userName, service) {
    const response = await agent.post('/api/queue/join').send(joinRequest(userName, service));
    return response.body.data;
}

// A user's notification messages (newest first)
async function getMessages(userName) {
    const response = await agent.get('/api/notifications').query({ userName: userName });
    const messages = [];
    for (let i = 0; i < response.body.notifications.length; i++) {
        messages.push(response.body.notifications[i].message);
    }
    return messages;
}

// A valid service (the values can be changed in each test)
function serviceBody(name) {
    return {
        name: name,
        description: "Help with careers.",
        date: "2026-12-10",
        time: "14:00",
        duration: 20,
        maxSize: 6,
        priority: "Medium"
    };
}

// Every test starts with an empty database and the 3 seeded services
beforeEach(async function () {
    await sequelize.sync({ force: true });
    await seedServices();
    jest.spyOn(console, 'log').mockImplementation(function () {});
    jest.spyOn(console, 'error').mockImplementation(function () {});
    await agent.post('/api/auth/register').send({
        first: "admin@test.com", second: "password12", role: "admin",
        cardNumber: "1234567890123456", cardExpiry: "12/99", cardCVV: "123"
    });
    await agent.post('/api/auth/login').send({ email: "admin@test.com", password: "password12" });
});

afterEach(function () {
    jest.restoreAllMocks();
});

afterAll(async function () {
    await sequelize.close();
});

describe('joining a queue: the server checks each value, and that the queue exists, is open and has room', function () {
    test('bad card number, expired card, bad CVV, bad date, bad time and bad cardholder name are refused', async function () {
        const cases = [
            { field: "cardNumber", value: "1234", message: "Card Number must be 16 digits (numbers only)!" },
            { field: "expDate", value: "01/20", message: "This card has expired!" },
            { field: "cvv", value: "1", message: "CVV must be 3 digits!" },
            { field: "queueDate", value: "2026-02-31", message: "Date must be YYYY-MM-DD." },
            { field: "queueTime", value: "25:00", message: "Time must be HH:MM." },
            { field: "cardName", value: "<b>x</b>", message: "Names cannot contain < or >." },
            { field: "cardName", value: "A", message: "Cardholder Name must be at least 2 characters." }
        ];

        for (let i = 0; i < cases.length; i++) {
            const body = joinRequest("a@test.com", "Tutoring Services");
            body[cases[i].field] = cases[i].value;
            const response = await agent.post('/api/queue/join').send(body);

            expect(response.status).toBe(400);
            expect(response.body.message).toBe(cases[i].message);
        }
        expect(await QueueEntry.count()).toBe(0);
    });

    test('a service that does not exist, a closed service and a full queue are refused', async function () {
        const unknown = await agent.post('/api/queue/join').send(joinRequest("a@test.com", "Pizza Party"));

        const tutoring = await Service.findOne({ where: { name: "Tutoring Services" } });
        await agent.post('/api/services/' + tutoring.id + '/close');
        const closed = await agent.post('/api/queue/join').send(joinRequest("a@test.com", "Tutoring Services"));

        // Financial Aid Office holds 8 people
        for (let i = 1; i <= 8; i++) {
            await join("p" + i + "@test.com", "Financial Aid Office");
        }
        const full = await agent.post('/api/queue/join').send(joinRequest("a@test.com", "Financial Aid Office"));

        expect(unknown.status).toBe(400);
        expect(unknown.body.message).toBe("This service does not exist.");
        expect(closed.status).toBe(400);
        expect(closed.body.message).toBe("This queue is closed right now.");
        expect(full.status).toBe(400);
        expect(full.body.message).toBe("This queue is full. Please try again later.");
    });

    test('the same person cannot be in the same queue twice', async function () {
        await join("a@test.com", "Tutoring Services");
        const again = await agent.post('/api/queue/join').send(joinRequest("a@test.com", "Tutoring Services"));

        expect(again.status).toBe(409);
        expect(again.body.message).toBe("You are already in this queue.");
        expect(await QueueEntry.count({ where: { userName: "a@test.com" } })).toBe(1);
    });
});

describe('leaving, cancelling, running late and checking in', function () {
    test('cancelling takes the person out of the queue: history record, the next person moves up and is told', async function () {
        const first = await join("a@test.com", "Academic Advising");
        await join("b@test.com", "Academic Advising");
        await join("c@test.com", "Academic Advising");

        const response = await agent.put('/api/queue/cancel').send({ queueId: first.id });
        const c = await QueueEntry.findOne({ where: { userName: "c@test.com" } });

        expect(response.status).toBe(200);
        expect(await QueueEntry.findByPk(first.id)).toBe(null);
        expect(c.position).toBe(2);
        expect(c.estimatedWaitTime).toBe(30);
        expect((await getMessages("c@test.com"))[0]).toBe("It's almost your turn! You are #2 in the Academic Advising queue, about 30 minutes left.");
        expect((await getMessages("a@test.com"))[0]).toBe("You are no longer in the Academic Advising queue.");
    });

    test('running late swaps the person with the one behind them, for everyone', async function () {
        const a = await join("a@test.com", "Academic Advising");
        await join("b@test.com", "Academic Advising");
        await join("c@test.com", "Academic Advising");

        const response = await agent.post('/api/queue/late').send({ queueId: a.id });
        const movedBack = await QueueEntry.findByPk(a.id);
        const movedUp = await QueueEntry.findOne({ where: { userName: "b@test.com" } });

        expect(response.status).toBe(200);
        expect(movedBack.position).toBe(2);
        expect(movedBack.estimatedWaitTime).toBe(30);
        expect(movedUp.position).toBe(1);
        expect(movedUp.estimatedWaitTime).toBe(0);
    });

    test('the last person cannot move back, and a missing id is refused', async function () {
        await join("a@test.com", "Academic Advising");
        const last = await join("b@test.com", "Academic Advising");

        const response = await agent.post('/api/queue/late').send({ queueId: last.id });
        const noId = await agent.post('/api/queue/late').send({});

        expect(response.status).toBe(400);
        expect(response.body.message).toBe("Nobody is behind you, so you cannot move back.");
        expect(noId.status).toBe(400);
    });

    test('checking in is saved on the queue entry, so staff can see it', async function () {
        const a = await join("a@test.com", "Tutoring Services");

        const response = await agent.post('/api/queue/check-in').send({ queueId: a.id });
        const missing = await agent.post('/api/queue/check-in').send({ queueId: "not-a-real-id" });

        expect(response.status).toBe(200);
        expect((await QueueEntry.findByPk(a.id)).checkedIn).toBe(true);
        expect(missing.status).toBe(404);
    });

    test('rescheduling refuses a date or time that is not real', async function () {
        const a = await join("a@test.com", "Tutoring Services");

        const response = await agent.put('/api/queue/reschedule').send({ queueId: a.id, newDate: "banana", newTime: "25:99" });

        expect(response.status).toBe(400);
        expect((await QueueEntry.findByPk(a.id)).queueDate).toBe("2026-12-01");
    });
});

describe('admin queue actions', function () {
    test('no-show marks the person the admin confirmed, even if the front changed', async function () {
        await join("a@test.com", "Academic Advising");
        const b = await join("b@test.com", "Academic Advising");

        const response = await agent.post('/api/admin/queue/no-show').send({ service: "Academic Advising", queueId: b.id });
        const gone = await agent.post('/api/admin/queue/no-show').send({ service: "Academic Advising", queueId: b.id });
        const records = await NotificationHistory.findAll({ where: { type: "history" } });

        expect(response.status).toBe(200);
        expect(records.length).toBe(1);
        expect(records[0].userName).toBe("b@test.com");
        expect(records[0].outcome).toBe("Missed");
        expect(await QueueEntry.count({ where: { userName: "a@test.com" } })).toBe(1);
        expect(gone.status).toBe(404);
    });

    test('moving someone up to #2 sends them "almost your turn"', async function () {
        await join("a@test.com", "Financial Aid Office");
        await join("b@test.com", "Financial Aid Office");
        const c = await join("c@test.com", "Financial Aid Office");

        await agent.post('/api/admin/queue/reorder').send({ queueId: c.id, direction: "up" });

        expect((await getMessages("c@test.com"))[0]).toBe("It's almost your turn! You are #2 in the Financial Aid Office queue, about 15 minutes left.");
    });

    test('call again sends the front person a new notification', async function () {
        const a = await join("a@test.com", "Tutoring Services");

        const response = await agent.post('/api/admin/queue/call-again').send({ queueId: a.id });

        expect(response.status).toBe(200);
        expect((await getMessages("a@test.com"))[0]).toBe("The Tutoring Services desk is calling you again. Please go there now.");
    });

    test('reaching #1 is announced even after the #2 alert was read', async function () {
        await join("a@test.com", "Tutoring Services");
        await join("b@test.com", "Tutoring Services");
        await agent.post('/api/notifications/viewed').send({ userName: "b@test.com" });

        await agent.post('/api/admin/queue/serve').send({ service: "Tutoring Services" });

        const messages = await getMessages("b@test.com");
        expect(messages[0]).toBe("It's your turn! Please go to the Tutoring Services desk now.");
        expect(messages[1]).toBe("It's almost your turn! You are #2 in the Tutoring Services queue, about 5 minutes left.");
    });

    test('after running late and coming back to #1, "next" is announced again (but never twice in a row)', async function () {
        const a = await join("a@test.com", "Financial Aid Office");
        await join("b@test.com", "Financial Aid Office");

        // a was "next", moves back to #2, then b is served and a is #1 again
        await agent.post('/api/queue/late').send({ queueId: a.id });
        await agent.post('/api/admin/queue/serve').send({ service: "Financial Aid Office" });
        // nothing changes for a now, so no new alert
        await agent.post('/api/admin/queue/reorder').send({ queueId: a.id, direction: "down" });

        const messages = await getMessages("a@test.com");
        expect(messages[0]).toBe("It's your turn! Please go to the Financial Aid Office desk now.");
        expect(messages[1]).toBe("It's almost your turn! You are #2 in the Financial Aid Office queue, about 15 minutes left.");
        expect(messages[2]).toBe("It's your turn! Please go to the Financial Aid Office desk now.");
        expect(messages.length).toBe(4);
    });

    test('the admin calendar is built from the services (new, edited and deleted ones)', async function () {
        const created = await agent.post('/api/services').send(serviceBody("Career Center"));
        await agent.put('/api/services/1').send({
            name: "Academic Advising", description: "Talk to an advisor.", date: "2026-12-05", time: "09:30", duration: 30, maxSize: 10, priority: "High"
        });
        await agent.delete('/api/services/3');

        const response = await agent.get('/api/admin/queue/appointments');
        const titles = [];
        for (let i = 0; i < response.body.appointments.length; i++) {
            titles.push(response.body.appointments[i].title + " " + response.body.appointments[i].date);
        }

        expect(created.status).toBe(201);
        expect(titles).toEqual(["Academic Advising 2026-12-05", "Financial Aid Office 2026-11-26", "Career Center 2026-12-10"]);
    });
});

describe('service changes keep the queues correct', function () {
    test('two services cannot share a name (upper/lower case does not matter)', async function () {
        const same = await agent.post('/api/services').send(serviceBody("tutoring services"));
        const rename = await agent.put('/api/services/2').send(serviceBody("Academic Advising"));

        expect(same.status).toBe(400);
        expect(same.body.message).toBe("A service with this name already exists.");
        expect(rename.status).toBe(400);
    });

    test('a built-in service keeps its name (the user pages use it), its other fields can change', async function () {
        const rename = await agent.put('/api/services/3').send(serviceBody("Peer Tutoring"));
        const edit = await agent.put('/api/services/3').send(serviceBody("Tutoring Services"));

        expect(rename.status).toBe(400);
        expect(rename.body.message).toBe("Tutoring Services is a built-in service: the Location and Join pages use its name, so it cannot be renamed. You can change the other fields.");
        expect(edit.status).toBe(200);
        expect((await Service.findByPk(3)).duration).toBe(20);
    });

    test('an added service cannot be renamed while people wait; with nobody waiting its history moves to the new name', async function () {
        const created = await agent.post('/api/services').send(serviceBody("Career Center"));
        const id = created.body.service.id;
        const a = await join("a@test.com", "Career Center");

        const whileWaiting = await agent.put('/api/services/' + id).send(serviceBody("Career Office"));

        await agent.post('/api/admin/queue/serve').send({ service: "Career Center" });
        const afterServed = await agent.put('/api/services/' + id).send(serviceBody("Career Office"));

        expect(a.position).toBe(1);
        expect(whileWaiting.status).toBe(400);
        expect(whileWaiting.body.message).toBe("1 person is still waiting in this queue. Serve or remove them before renaming it.");
        expect(afterServed.status).toBe(200);
        expect(await NotificationHistory.count({ where: { type: "history", service: "Career Office" } })).toBe(1);
    });

    test('a new duration gives the people already waiting their new wait time', async function () {
        await join("a@test.com", "Tutoring Services");
        await join("b@test.com", "Tutoring Services");

        const body = serviceBody("Tutoring Services");
        body.duration = 12;
        await agent.put('/api/services/3').send(body);

        expect((await QueueEntry.findOne({ where: { userName: "b@test.com" } })).estimatedWaitTime).toBe(12);
    });

    test('a service with people waiting cannot be deleted', async function () {
        await join("a@test.com", "Tutoring Services");

        const response = await agent.delete('/api/services/3');

        expect(response.status).toBe(400);
        expect(response.body.message).toBe("1 person is still waiting in this queue. Serve or remove them first.");
        expect(await Service.count()).toBe(3);
    });

    test('bad values are refused: half minutes, February 31, HTML, and an id that is not a number', async function () {
        const half = serviceBody("Half");
        half.duration = 2.5;
        const feb = serviceBody("Feb");
        feb.date = "2026-02-31";
        const html = serviceBody("<img src=x>");

        expect((await agent.post('/api/services').send(half)).status).toBe(400);
        expect((await agent.post('/api/services').send(feb)).status).toBe(400);
        expect((await agent.post('/api/services').send(html)).status).toBe(400);
        expect((await agent.get('/api/services/abc')).status).toBe(404);
    });

    test('every service gets its queue row, also in a database made before queue rows existed', async function () {
        await Queue.destroy({ where: {} });

        await seedServices();

        expect(await Queue.count()).toBe(3);
    });
});

describe('history', function () {
    test('can be read for one day, and is linked to the account', async function () {
        const user = await UserCredentials.create({ email: "a@test.com", password: "hashed", role: "user" });
        await history.recordEntry("a@test.com", "Tutoring Services", "Served", 3);
        const old = await history.recordEntry("b@test.com", "Tutoring Services", "Missed", 9);
        old.date = "2026-01-02";
        await old.save();

        const today = await agent.get('/api/history').query({ date: history.formatDate(new Date()) });
        const record = await NotificationHistory.findOne({ where: { type: "history", userName: "a@test.com" } });

        expect(today.body.history.length).toBe(1);
        expect(today.body.history[0].userName).toBe("a@test.com");
        expect(record.userId).toBe(user.id);
    });
});

describe('errors always come back as JSON', function () {
    test('no body, broken JSON and an unknown API route', async function () {
        const noBody = await agent.post('/api/queue/leave');
        const broken = await agent.post('/api/queue/join').set('Content-Type', 'application/json').send('{"service": ');
        const unknown = await agent.get('/api/nothing-here');

        expect(noBody.status).toBe(400);
        expect(noBody.body.message).toBe("Queue ID is required.");
        expect(broken.status).toBe(400);
        expect(broken.body.message).toBe("The request body is not valid JSON.");
        expect(unknown.status).toBe(404);
        expect(unknown.body.success).toBe(false);
    });
});

describe('registration', function () {
    test('an email without a proper ending gets a clear message (not a server error)', async function () {
        const response = await agent.post('/api/auth/register').send({ first: "test@test", second: "password123", role: "user" });

        expect(response.status).toBe(400);
        expect(response.body.error).toBe("Please enter a valid email, like name@uh.edu.");
    });

    test('the profile says if the account is a user or an admin (used by guard.js)', async function () {
        await agent.post('/api/auth/register').send({ first: "a@test.com", second: "password123", role: "user" });

        const response = await agent.get('/api/auth/profile').query({ email: "a@test.com" });

        expect(response.body.role).toBe("user");
    });
});
