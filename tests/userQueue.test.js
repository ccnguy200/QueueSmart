// unit testing will test API routes (join and leave), inputs validations, and wait-time estimation logic outputs correct calculation
// total unit testing: run 'npm test' (will run for all test files)
// isolated unit testing: run 'npx jest tests/userQueue.test.js'

// intial setup: setup configurations for express and sending reqs and importing queue arr for testing
const sendRequest = require('supertest');
const importApp = require('../server');
const { sequelize, QueueEntry, NotificationHistory } = require('../tables');
const { seedServices } = require('../routes/services');

// test suite: 'Unit Tests for User Queue Module'
describe('Unit Tests for User Module', () => {
    // clear in-memory database before each test
    beforeEach(async () => {
        await sequelize.sync({ force: true });
        await seedServices();
    });

    // test 1: will test input validation for payment details and other required fields
    // expected output: should return 400 error if required fields are missing
    test('Return 400 error message if missing required fields', async () => {
        // incomplete payment details
        const incompleteDetails = {
            service: "Academic Advising"
        };
        
        const response = await sendRequest(importApp).post('/api/queue/join').send(incompleteDetails);

        // expected message: 400 error message w/ rejection
        expect(response.statusCode).toBe(400);
        expect(response.body.success).toBe(false);
    });

    // test 2: will test join route and wait-time logic for first person joining an empty queue
    // expected output: person should get position 1 and wait time = 0
    test('First person to join queue will be at position 1 and have wait time = 0', async () => {
        // valid test example
        const validExample = {
            userName: "Mary Jane",
            service: "Academic Advising",
            queueDate: "2026-10-12",
            queueTime: "07:00",
            cardName: "Mary Jane",
            cardNumber: "1234567898765432",
            expDate: "12/99",
            cvv: "123"
        };

        // send request to api join route
        const response = await sendRequest(importApp).post('/api/queue/join').send(validExample);

        // expected output: status code 201 / position = 1 / wait time = 0
        expect(response.statusCode).toBe(201);
        expect(response.body.data.position).toBe(1);
        expect(response.body.data.estimatedWaitTime).toBe(0);
    });

    // test 3: will test join route and wait-time logic for second person joining behind the first person
    // expectec output: person should get position 2 and wait time = 30 (for academic advising in this case)
    test('Second person to join queue will be at position 2 and have wait time = 30', async () => {
        // add hypothetical first person to database
        await QueueEntry.create({
            userName: "First person",
            service: "Academic Advising",
            position: 1,
            queueDate: "2026-10-12",
            queueTime: "07:00",
            status: "waiting"
        });

        // valid test example
        const validExample = {
            userName: "Bob Jones",
            service: "Academic Advising",
            queueDate: "2026-10-12",
            queueTime: "07:10",
            cardName: "Bob Jones",
            cardNumber: "9876543212345678",
            expDate: "12/99",
            cvv: "321"
        };

        // send request to api join route
        const response = await sendRequest(importApp).post('/api/queue/join').send(validExample);

        // expected output: status code 201 / position = 2 / wait time = 30
        expect(response.statusCode).toBe(201);
        expect(response.body.data.position).toBe(2);
        expect(response.body.data.estimatedWaitTime).toBe(30); // rule based logic: (2-1)*30 = 30
    });

    // test 4: will test leave route where user leaves or cancels a queue
    // expected output: user should be able to leave successfully and their entry should be removed from database
    test('User leaves queue successfully', async () => {
        // add hypothetical entry into database
        const entry = await QueueEntry.create({
            userName: "Person in queue",
            service: "Academic Advising",
            position: 1,
            queueDate: "2026-10-12",
            queueTime: "07:00",
            status: "waiting"
        });

        // send request to api leave route
        const response = await sendRequest(importApp).post('/api/queue/leave').send({ queueId: entry.id });

        // expected output: status code 200 / entry should be removed from database
        expect(response.statusCode).toBe(200);
        const count = await QueueEntry.count();
        expect(count).toBe(0);
    });

    // test 5: will test reschedule route for calendar feature
    // expected output: appt date and time should be updated successfully
    test('User reschedules appointment successfully', async () => {
        // add hypothetical entry into database
        const entry = await QueueEntry.create({
            userName: "Reschedule User",
            service: "Academic Advising",
            position: 1,
            queueDate: "2026-10-16",
            queueTime: "09:00",
            status: "waiting"
        });

        // valid rescheduling details to send
        const reschedulePayload = {
            queueId: entry.id,
            newDate: "2026-10-17",
            newTime: "10:00"
        };

        // send request to api reschedule route
        const response = await sendRequest(importApp).put('/api/queue/reschedule').send(reschedulePayload);

        // expected output: status code 200 / date and time to update successfully
        expect(response.statusCode).toBe(200);
        const updated = await QueueEntry.findByPk(entry.id);
        expect(updated.queueDate).toBe("2026-10-17");
        expect(updated.queueTime).toBe("10:00");
    });

    // test 6: will test cancel route for calendar fearure
    // expected output: appt is taken out of the queue (the same as leaving) with a 'Left Queue' history record
    test('User cancels appointment successfully', async () => {
        // add hypothetical entry into database
        const entry = await QueueEntry.create({
            userName: "Cancel User",
            service: "Financial Aid Office",
            position: 1,
            queueDate: "2026-10-16",
            queueTime: "05:00",
            status: "waiting"
        });

        // send request to api cancel route
        const response = await sendRequest(importApp).put('/api/queue/cancel').send({ queueId: entry.id });

        // expected output: status code 200 / target appt removed from the queue + history record saved
        expect(response.statusCode).toBe(200);
        const updated = await QueueEntry.findByPk(entry.id);
        expect(updated).toBe(null);
        const records = await NotificationHistory.findAll({ where: { type: "history", userName: "Cancel User" } });
        expect(records.length).toBe(1);
        expect(records[0].outcome).toBe("Left Queue");
    });

    // test 7: Joining must link the entry to the service Queue and the user (foreign keys)
    test('Joining links the entry to the service Queue and user', async () => {
        const { Service, Queue, UserCredentials } = require('../tables');
        // the seeded Academic Advising service and its queue row
        const svc = await Service.findOne({ where: { name: "Academic Advising" } });
        const queue = await Queue.findOne({ where: { serviceId: svc.id } });
        const user = await UserCredentials.create({ email: "fk@test.com", password: "hashed", role: "user" });

        const res = await sendRequest(importApp).post('/api/queue/join').send({
            userName: "fk@test.com", service: "Academic Advising",
            queueDate: "2026-10-12", queueTime: "07:00",
            cardName: "Test", cardNumber: "1234567890123456", expDate: "12/99", cvv: "123"
        });
        expect(res.statusCode).toBe(201);

        const entry = await QueueEntry.findOne({ where: { userName: "fk@test.com" } });
        expect(entry.queueId).toBe(queue.id);
        expect(entry.userId).toBe(user.id);
    });

    // test 8: will test smart wait-time estimation using historical served entries
    // expected output: wait time should reflect historical service durations rather than static baseline
    test('Join route adjusts estimated wait time using historical served entries', async () => {
        // add hypothetical served entries for academic advisign into database
        await QueueEntry.create({
            userName: "Past Student 1",
            service: "Academic Advising",
            position: 1,
            queueDate: "2026-10-10",
            queueTime: "09:00",
            status: "served",
            actualDuration: 40
        });

        await QueueEntry.create({
            userName: "Past Student 2",
            service: "Academic Advising",
            position: 2,
            queueDate: "2026-10-10",
            queueTime: "09:40",
            status: "served",
            actualDuration: 50
        });

        // add a currently waiting person so the next joiner is at position 2
        await QueueEntry.create({
            userName: "Current Waiting User",
            service: "Academic Advising",
            position: 1,
            queueDate: "2026-10-12",
            queueTime: "07:00",
            status: "waiting"
        });

        const validExample = {
            userName: "Smart Test User",
            service: "Academic Advising",
            queueDate: "2026-10-12",
            queueTime: "07:15",
            cardName: "Smart Test User",
            cardNumber: "1234567898765432",
            expDate: "12/99",
            cvv: "123"
        };

        const response = await sendRequest(importApp).post('/api/queue/join').send(validExample);

        // expected output:
        // historicalAvg = 30 * 1.04 = 31.2; blended = Math.round(31.2 * 0.7 + 30 * 0.3) = 31
        // position 2 => estimatedWaitTime = (2 - 1) * 31 = 31
        expect(response.statusCode).toBe(201);
        expect(response.body.data.position).toBe(2);
        expect(response.body.data.estimatedWaitTime).toBe(31);
        expect(response.body.waitTimeMeta).toBeDefined();
        expect(response.body.waitTimeMeta.smartDurationMinutes).toBe(31);
        expect(response.body.waitTimeMeta.estimationSource).toBe("historical_trend");
        expect(response.body.waitTimeMeta.historicalSampleSize).toBe(2);
    });

    // smart-estimate endpoint: uses persisted served history when no served QueueEntry rows exist
    test('Smart estimate endpoint uses served history', async () => {
        const { NotificationHistory } = require('../tables');
        await NotificationHistory.create({ userName: "h1@test.com", type: "history", message: "served", service: "Academic Advising", outcome: "Served", wait: 40, date: "2026-10-10" });
        await NotificationHistory.create({ userName: "h2@test.com", type: "history", message: "served", service: "Academic Advising", outcome: "Served", wait: 50, date: "2026-10-10" });

        const response = await sendRequest(importApp).get('/api/queue/smart-estimate?service=Academic Advising');

        expect(response.statusCode).toBe(200);
        expect(response.body.success).toBe(true);
        expect(response.body.source).toBe("historical_actuals");
        expect(response.body.sampleSize).toBe(2);
        // avg 45 blended with baseline 30 => round(45*0.7 + 30*0.3) = 41
        expect(response.body.durationMinutes).toBe(41);
    });

    // smart-estimate endpoint: falls back to baseline when there is no history
    test('Smart estimate endpoint falls back to baseline', async () => {
        const response = await sendRequest(importApp).get('/api/queue/smart-estimate?service=Academic Advising');

        expect(response.statusCode).toBe(200);
        expect(response.body.success).toBe(true);
        expect(response.body.source).toBe("baseline");
        expect(response.body.durationMinutes).toBe(30);
    });

    // smart-estimate endpoint: requires a service name
    test('Smart estimate endpoint requires a service', async () => {
        const response = await sendRequest(importApp).get('/api/queue/smart-estimate');

        expect(response.statusCode).toBe(400);
        expect(response.body.success).toBe(false);
    });
});
