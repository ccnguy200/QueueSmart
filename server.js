// server.js
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const { DataTypes } = require('sequelize');

const { sequelize } = require('./tables');
const { router: userQueueRouter } = require('./routes/userQueue');
const { router: notificationRouter } = require('./routes/notifications');
const { router: serviceRouter, seedServices } = require('./routes/services');
const { router: historyRouter } = require('./routes/history');
const { router: adminQueueRouter } = require('./routes/adminQueue');
const { router: authRouter, resetUsers } = require('./routes/auth');
const { requireAdmin } = require('./configuration/adminSession');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware setup
app.use(cors());
app.use(bodyParser.json());

// A request without a JSON body still gets an empty body, so every route can read req.body safely
app.use(function (req, res, next) {
    if (req.body === undefined) {
        req.body = {};
    }
    next();
});

// Front-end pages (html_files/), javascript files, and images, so the pages can call the API on the same server
app.use('/html_files', express.static(path.join(__dirname, 'html_files')));
app.use('/images', express.static(path.join(__dirname, 'images')));
app.use('/javascript_files', express.static(path.join(__dirname, 'javascript_files')));

// Front-end files in the main folder (server.js, routes/ and tests/ are not shared)
const frontEndFiles = ['index.html', 'styles.css'];
for (let i = 0; i < frontEndFiles.length; i++) {
    app.get('/' + frontEndFiles[i], function (req, res) {
        res.sendFile(frontEndFiles[i], { root: __dirname });
    });
}

// The browser asks every site for /favicon.ico: answer with the logo (without it every first page load logs a 404)
app.get('/favicon.ico', function (req, res) {
    res.sendFile('logo.svg', { root: path.join(__dirname, 'images') });
});

// Home page
app.get('/', function (req, res) {
    res.sendFile('index.html', { root: __dirname });
});

// Mount User Queue API Routes
app.use('/api/queue', userQueueRouter);

// Mount Notification API Routes
app.use('/api/notifications', notificationRouter);

// Mount Service Management API Routes
app.use('/api/services', serviceRouter);

// Mount History API Routes
app.use('/api/history', historyRouter);

// Mount Admin Queue API Routes
app.use('/api/admin/queue', requireAdmin, adminQueueRouter);

// Mount Admin Reporting API Routes (admin-only)
app.use('/api/admin/reports', requireAdmin, require('./routes/adminReports').router);

// Mount Authentication Routes
app.use('/api/auth', authRouter);

// Health check route
app.get('/api/health', (req, res) => {
    res.send('QueueSmart API Server is running...');
});

// An API route that does not exist answers with JSON (not an HTML page)
app.use('/api', function (req, res) {
    res.status(404).json({ success: false, message: "API route not found." });
});

// Any error a route did not handle answers with a short JSON message
// (Express's own error page would show the stack trace and the file paths on this computer)
app.use(function (err, req, res, next) {
    console.error(err);
    let message = "Server error. Please try again.";
    if (err.type === "entity.parse.failed") {
        message = "The request body is not valid JSON.";
    }
    res.status(err.status || 500).json({ success: false, message: message, error: message });
});

// Databases made before the checkedIn and almostAlert columns existed: add them (sync() does not change existing tables)
async function addMissingColumns() {
    const columns = await sequelize.getQueryInterface().describeTable('QueueEntries');
    if (columns.checkedIn === undefined) {
        await sequelize.getQueryInterface().addColumn('QueueEntries', 'checkedIn', { type: DataTypes.BOOLEAN, defaultValue: false });
    }
    if (columns.almostAlert === undefined) {
        await sequelize.getQueryInterface().addColumn('QueueEntries', 'almostAlert', { type: DataTypes.STRING(10), defaultValue: "" });
    }
}

// Sync SQLite Database, seed the mock services, and start listening if run directly.
// (When required by the tests, the tests control syncing in their own beforeAll/beforeEach.)
if (require.main === module) {
    sequelize.sync()
        .then(async () => {
            await addMissingColumns();
            await seedServices();
            console.log('SQLite Database Connected & Synced.');
            app.listen(PORT, (err) => {
                // Express 5 passes the error here, for example when another server already uses the port
                if (err) {
                    console.error('Could not start: port ' + PORT + ' is already in use. Is QueueSmart already running in another window?');
                    process.exit(1);
                }
                console.log(`QueueSmart Backend running on http://localhost:${PORT}`);
            });
        })
        .catch(function (err) {
            const message = String((err && err.message) || err);
            if (message.indexOf('SQLITE_ERROR') !== -1) {
                console.error('\nCould not start: your local queueSmart.sqlite has an old schema.');
                console.error('Reset the local database and start again:');
                console.error('    npm run reset-db\n');
            } else {
                console.error(err);
            }
            process.exit(1);
        });
}

module.exports = app;
module.exports.resetUsers = resetUsers;
