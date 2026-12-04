// Unit tests: after every queue change, the people still waiting are renumbered
// and get the smart wait time again (getSmartWaitTimeFeature in routes/userQueue.js)
const request = require('supertest');
const app = require('../server');
// a logged-in admin (the admin routes need a real admin session)
const agent = request.agent(app);
const { sequelize, NotificationHistory, QueueEntry } = require('../tables');
const { seedServices } = require('../routes/services');

// One call of the desk in the History table: someone was served (or missed their turn) at that time,
// after waiting "wait" minutes in the queue
function pastCall(service, outcome, wait, time) {
    return NotificationHistory.create({
        userName: "past@test.com",
        type: "history",
        message: "past@test.com was " + outcome + " from the " + service + " queue.",
        service: service,
        outcome: outcome,
        wait: wait,
        timestamp: time
    });
}

// Someone waiting in a queue right now
function waitingEntry(userName, service, position) {
    return QueueEntry.create({
        userName: userName,
        service: service,
        position: position,
        queueDate: "2026-12-01",
        queueTime: "10:30",
        status: "waiting"
    });
}

// A valid join request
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

// Every test starts with an empty database
beforeEach(async function () {
    await sequelize.sync({ force: true });
    await seedServices();
    jest.spyOn(console, 'log').mockImplementation(function () {});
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

describe('the people still waiting keep the smart wait time', function () {
    test('after the admin serves someone', async function () {
        // served Tutoring visits waited 1 and 20 minutes, and a (just served) waited 0:
        // average 7, Math.round(7 * 0.7 + 5 * 0.3) = 6 minutes per person
        await pastCall("Tutoring Services", "Served", 1, new Date(2026, 10, 2, 9, 0));
        await pastCall("Tutoring Services", "Served", 20, new Date(2026, 10, 2, 9, 15));
        await waitingEntry("a@test.com", "Tutoring Services", 1);
        await waitingEntry("b@test.com", "Tutoring Services", 2);
        await waitingEntry("c@test.com", "Tutoring Services", 3);

        const response = await agent.post('/api/admin/queue/serve').send({ service: "Tutoring Services" });
        const c = await QueueEntry.findOne({ where: { userName: "c@test.com" } });

        expect(response.status).toBe(200);
        expect(c.position).toBe(2);
        expect(c.estimatedWaitTime).toBe(6);
    });

    test('after someone leaves', async function () {
        await pastCall("Tutoring Services", "Served", 1, new Date(2026, 10, 2, 9, 0));
        await pastCall("Tutoring Services", "Served", 20, new Date(2026, 10, 2, 9, 15));
        const a = await waitingEntry("a@test.com", "Tutoring Services", 1);
        await waitingEntry("b@test.com", "Tutoring Services", 2);
        await waitingEntry("c@test.com", "Tutoring Services", 3);

        await agent.post('/api/queue/leave').send({ queueId: a.id });
        const c = await QueueEntry.findOne({ where: { userName: "c@test.com" } });

        // leaving is not a served visit: average (1 + 20) / 2 = 10.5, Math.round(10.5 * 0.7 + 5 * 0.3) = 9 minutes per person
        expect(c.position).toBe(2);
        expect(c.estimatedWaitTime).toBe(9);
    });

    test('after the admin moves someone up', async function () {
        await pastCall("Tutoring Services", "Served", 1, new Date(2026, 10, 2, 9, 0));
        await pastCall("Tutoring Services", "Served", 20, new Date(2026, 10, 2, 9, 15));
        await waitingEntry("a@test.com", "Tutoring Services", 1);
        await waitingEntry("b@test.com", "Tutoring Services", 2);
        const c = await waitingEntry("c@test.com", "Tutoring Services", 3);

        await agent.post('/api/admin/queue/reorder').send({ queueId: c.id, direction: "up" });
        const movedUp = await QueueEntry.findOne({ where: { userName: "c@test.com" } });
        const movedDown = await QueueEntry.findOne({ where: { userName: "b@test.com" } });

        // 9 minutes per person (the same as above)
        expect(movedUp.position).toBe(2);
        expect(movedUp.estimatedWaitTime).toBe(9);
        expect(movedDown.position).toBe(3);
        expect(movedDown.estimatedWaitTime).toBe(18);
    });

    test('someone leaving keeps the order the admin set', async function () {
        const a = await waitingEntry("a@test.com", "Tutoring Services", 1);
        await waitingEntry("b@test.com", "Tutoring Services", 2);
        const c = await waitingEntry("c@test.com", "Tutoring Services", 3);

        // the admin moves c above b, then a leaves
        await agent.post('/api/admin/queue/reorder').send({ queueId: c.id, direction: "up" });
        await agent.post('/api/queue/leave').send({ queueId: a.id });

        expect((await QueueEntry.findOne({ where: { userName: "c@test.com" } })).position).toBe(1);
        expect((await QueueEntry.findOne({ where: { userName: "b@test.com" } })).position).toBe(2);
    });
});
