// Unit tests for the Reporting module (administrator usage reports + CSV export)
const request = require('supertest');
const app = require('../server');
const { sequelize, QueueEntry } = require('../tables');
const { seedServices } = require('../routes/services');
const history = require('../routes/history');

describe('Reporting Module', function () {
    beforeEach(async () => {
        await sequelize.sync({ force: true });
        await seedServices();
    });

    afterAll(async () => {
        await sequelize.close();
    });

    test('summary starts empty', async () => {
        const res = await request(app).get('/api/reports/summary');
        expect(res.statusCode).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.summary.served).toBe(0);
        expect(res.body.summary.waiting).toBe(0);
    });

    test('summary counts served people and average wait', async () => {
        await history.recordEntry('a@test.com', 'Academic Advising', 'Served', 10);
        await history.recordEntry('b@test.com', 'Academic Advising', 'Served', 20);
        await history.recordEntry('c@test.com', 'Tutoring Services', 'Missed', 0);

        const res = await request(app).get('/api/reports/summary');
        expect(res.body.summary.served).toBe(2);
        expect(res.body.summary.missed).toBe(1);
        expect(res.body.summary.avgWait).toBe(15);

        const academic = res.body.byService.filter(function (s) { return s.service === 'Academic Advising'; })[0];
        expect(academic.served).toBe(2);
        expect(academic.avgWait).toBe(15);
    });

    test('summary counts waiting and canceled from queue entries', async () => {
        await QueueEntry.create({ userName: 'w@test.com', service: 'Academic Advising', position: 1, queueDate: '2026-11-10', queueTime: '09:00', status: 'waiting' });
        await QueueEntry.create({ userName: 'c@test.com', service: 'Academic Advising', position: 2, queueDate: '2026-11-10', queueTime: '09:00', status: 'Canceled' });

        const res = await request(app).get('/api/reports/summary');
        expect(res.body.summary.waiting).toBe(1);
        expect(res.body.summary.canceled).toBe(1);
    });

    test('users endpoint aggregates participation per user', async () => {
        await history.recordEntry('alice@test.com', 'Academic Advising', 'Served', 10);
        await history.recordEntry('alice@test.com', 'Tutoring Services', 'Served', 4);
        await history.recordEntry('bob@test.com', 'Academic Advising', 'Missed', 0);

        const res = await request(app).get('/api/reports/users');
        expect(res.body.success).toBe(true);

        const alice = res.body.users.filter(function (u) { return u.userName === 'alice@test.com'; })[0];
        expect(alice.total).toBe(2);
        expect(alice.served).toBe(2);
        expect(alice.avgWait).toBe(7);

        const bob = res.body.users.filter(function (u) { return u.userName === 'bob@test.com'; })[0];
        expect(bob.missed).toBe(1);
    });

    test('service filter limits the report', async () => {
        await history.recordEntry('a@test.com', 'Academic Advising', 'Served', 10);
        await history.recordEntry('b@test.com', 'Tutoring Services', 'Served', 5);

        const res = await request(app).get('/api/reports/summary?service=Academic Advising');
        expect(res.body.byService.length).toBe(1);
        expect(res.body.byService[0].service).toBe('Academic Advising');
        expect(res.body.summary.served).toBe(1);
    });

    test('date filter excludes out-of-range records', async () => {
        await history.recordEntry('a@test.com', 'Academic Advising', 'Served', 10);

        const res = await request(app).get('/api/reports/summary?start=2000-01-01&end=2000-12-31');
        expect(res.body.summary.served).toBe(0);
    });

    test('CSV export returns a downloadable summary', async () => {
        await history.recordEntry('a@test.com', 'Academic Advising', 'Served', 10);

        const res = await request(app).get('/api/reports/export?type=summary');
        expect(res.statusCode).toBe(200);
        expect(res.headers['content-type']).toContain('text/csv');
        expect(res.text).toContain('Service,Served,Missed');
        expect(res.text).toContain('Academic Advising');
        expect(res.text).toContain('TOTAL');
    });

    test('CSV export supports users and history', async () => {
        await history.recordEntry('a@test.com', 'Academic Advising', 'Served', 10);

        const users = await request(app).get('/api/reports/export?type=users');
        expect(users.text).toContain('User,Full Name');
        expect(users.text).toContain('a@test.com');

        const full = await request(app).get('/api/reports/export?type=history');
        expect(full.text).toContain('Date,User,Service,Outcome');
    });
});
