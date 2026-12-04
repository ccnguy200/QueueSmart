// npm run reset-db: start over with an empty database (no accounts, queues or history, the 3 services seeded again)
// It empties the tables instead of deleting the file, so it also works while the server is running
// (a deleted file stays open in the running server, and every save after that fails)
// and it also fixes a database file made by older code.
const { sequelize } = require('../tables');
const { seedServices } = require('../routes/services');

sequelize.sync({ force: true })
    .then(function () {
        return seedServices();
    })
    .then(function () {
        console.log('Database reset: accounts, queues and history are empty, and the 3 services are back.');
        return sequelize.close();
    })
    .catch(function (err) {
        console.error('Could not reset the database:', err.message);
        process.exit(1);
    });
