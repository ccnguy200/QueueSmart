// Unit tests for the front-end page routes in server.js
const request = require('supertest');
const app = require('../server');

describe('front-end pages', function () {
    test('the home page opens', async function () {
        const response = await request(app).get('/');

        expect(response.status).toBe(200);
        expect(response.text).toContain("<title>QueueSmart</title>");
    });

    test('pages in html_files/ open', async function () {
        const response = await request(app).get('/html_files/home_page/login.html');

        expect(response.status).toBe(200);
        expect(response.text).toContain("<title>Login</title>");
    });

    test('images open', async function () {
        const response = await request(app).get('/images/logo.svg');

        expect(response.status).toBe(200);
    });

    test('the browser icon (/favicon.ico) is the logo, not a 404', async function () {
        const response = await request(app).get('/favicon.ico');

        expect(response.status).toBe(200);
        expect(response.headers['content-type']).toContain('image/svg+xml');
    });

    test('front-end files in the main and javascript folder open', async function () {
        const files = ['/index.html', '/styles.css', '/javascript_files/authentication.js', '/javascript_files/popup.js', '/javascript_files/location.js', '/javascript_files/bell.js', '/javascript_files/guard.js'];

        for (let i = 0; i < files.length; i++) {
            const response = await request(app).get(files[i]);
            expect(response.status).toBe(200);
        }
    });

    test('back-end files are not shared', async function () {
        const files = ['/server.js', '/package.json', '/scripts/resetDb.js', '/scripts/seed-demo.js', '/routes/notifications.js', '/routes/cardCheck.js', '/tests/pages.test.js'];

        for (let i = 0; i < files.length; i++) {
            const response = await request(app).get(files[i]);
            expect(response.status).toBe(404);
        }
    });

    test('the database file and database code are not shared', async function () {
        const files = ['/queueSmart.sqlite', '/configuration/databaseConfig.js', '/tables/index.js', '/tables/NotificationHistory.js'];

        for (let i = 0; i < files.length; i++) {
            const response = await request(app).get(files[i]);
            expect(response.status).toBe(404);
        }
    });
});

describe('GET /api/health', function () {
    test('says the server is running', async function () {
        const response = await request(app).get('/api/health');

        expect(response.status).toBe(200);
        expect(response.text).toBe("QueueSmart API Server is running...");
    });
});
