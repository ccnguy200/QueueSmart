// Unit tests for the Smart Queue Assistant (history-based estimates + recommendations)
const request = require('supertest');
const app = require('../server');
const { sequelize, QueueEntry } = require('../tables');
const { seedServices } = require('../routes/services');
const { recordEntry } = require('../routes/history');

describe('Smart Queue Assistant', function () {
    beforeEach(async () => {
        await sequelize.sync({ force: true });
        await seedServices();
    });

    afterAll(async () => {
        await sequelize.close();
    });

    test('returns an estimate for a selected service', async () => {
        await QueueEntry.create({ userName: 'a', service: 'Academic Advising', position: 1, queueDate: '2026-11-10', queueTime: '09:00', status: 'waiting' });
        await QueueEntry.create({ userName: 'b', service: 'Academic Advising', position: 2, queueDate: '2026-11-10', queueTime: '09:00', status: 'waiting' });

        const res = await request(app).get('/api/smart/assistant?service=Academic Advising');
        expect(res.statusCode).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.selected).toBeTruthy();
        expect(res.body.selected.waiting).toBe(2);
        expect(res.body.recommendation).toContain('minutes');
    });

    test('uses the historical average wait when available', async () => {
        await recordEntry('x@test.com', 'Academic Advising', 'Served', 12);
        await recordEntry('y@test.com', 'Academic Advising', 'Served', 8);

        const res = await request(app).get('/api/smart/assistant?service=Academic Advising');
        expect(res.body.selected.avgWait).toBe(10);
    });

    test('recommends a shorter alternative service', async () => {
        // Academic Advising is busy; Tutoring Services and Financial Aid are empty
        for (let i = 1; i <= 3; i++) {
            await QueueEntry.create({ userName: 'u' + i, service: 'Academic Advising', position: i, queueDate: '2026-11-10', queueTime: '09:00', status: 'waiting' });
        }

        const res = await request(app).get('/api/smart/assistant?service=Academic Advising');
        expect(res.body.alternatives.length).toBeGreaterThan(0);
        const names = res.body.alternatives.map(function (a) { return a.service; });
        expect(names).toContain('Tutoring Services');
    });

    test('unknown service returns no selection', async () => {
        const res = await request(app).get('/api/smart/assistant?service=Does Not Exist');
        expect(res.statusCode).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.selected).toBe(null);
    });

    test('computes a best time to join from history', async () => {
        await recordEntry('x@test.com', 'Academic Advising', 'Served', 10);

        const res = await request(app).get('/api/smart/assistant?service=Academic Advising');
        expect(res.body.bestTime).toMatch(/^[0-2][0-9]:00$/);
    });
});
