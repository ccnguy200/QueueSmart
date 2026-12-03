// Seeds a demo-ready database: services, an admin account, sample users,
// participation history (so the smart wait-time feature has real data),
// and a few people waiting so the admin can serve during the demo.
//
// Run BEFORE `npm start`:
//     node scripts/seed-demo.js      (or: npm run seed-demo)

const bcrypt = require('bcryptjs');
const { sequelize, Service, Queue, QueueEntry, UserCredentials, UserProfile } = require('../tables');
const history = require('../routes/history');

async function makeUser(email, fullName) {
    const user = await UserCredentials.create({ email: email, password: 'seeded', role: 'user' });
    await UserProfile.create({ userId: user.id, fullName: fullName, email: email });
    return user;
}

(async () => {
    await sequelize.sync({ force: true });

    const services = [
        { name: 'Academic Advising', description: 'Talk to an advisor about course selection.', duration: 30, maxSize: 10, priority: 'High', open: true, date: '2026-10-26', time: '09:00' },
        { name: 'Financial Aid Office', description: 'Help with FAFSA, scholarships, and aid questions.', duration: 24, maxSize: 8, priority: 'Medium', open: true, date: '2026-11-26', time: '12:00' },
        { name: 'Tutoring Services', description: 'One-on-one tutoring for selected courses.', duration: 5, maxSize: 5, priority: 'Low', open: true, date: '2026-11-05', time: '02:00' }
    ];
    for (let i = 0; i < services.length; i++) {
        const svc = await Service.create(services[i]);
        await Queue.create({ serviceId: svc.id, status: 'open' });
    }

    // Admin account for the demo (password: password12)
    const admin = await UserCredentials.create({
        email: 'admin@school.edu',
        password: await bcrypt.hash('password12', 10),
        role: 'admin'
    });
    await UserProfile.create({ userId: admin.id, fullName: 'Admin User', email: 'admin@school.edu' });

    // Sample users (used for participation history)
    await makeUser('alice@school.edu', 'Alice Johnson');
    await makeUser('bob@school.edu', 'Bob Smith');
    await makeUser('carol@school.edu', 'Carol Diaz');
    await makeUser('dave@school.edu', 'Dave Lee');
    await makeUser('erin@school.edu', 'Erin Park');

    // Past participation so the smart wait-time feature has genuine history
    await history.recordEntry('alice@school.edu', 'Academic Advising', 'Served', 18);
    await history.recordEntry('bob@school.edu', 'Academic Advising', 'Served', 12);
    await history.recordEntry('carol@school.edu', 'Tutoring Services', 'Served', 4);
    await history.recordEntry('dave@school.edu', 'Academic Advising', 'Missed', 0);
    await history.recordEntry('erin@school.edu', 'Financial Aid Office', 'Left Queue', 25);

    // People currently waiting (so the admin can serve / reorder during the demo)
    await QueueEntry.create({ userName: 'frank@school.edu', service: 'Academic Advising', position: 1, queueDate: '2026-12-10', queueTime: '09:00', status: 'waiting' });
    await QueueEntry.create({ userName: 'grace@school.edu', service: 'Academic Advising', position: 2, queueDate: '2026-12-10', queueTime: '10:00', status: 'waiting' });
    await QueueEntry.create({ userName: 'heidi@school.edu', service: 'Tutoring Services', position: 1, queueDate: '2026-12-10', queueTime: '09:30', status: 'waiting' });

    await sequelize.close();
    console.log('Demo data seeded.');
    console.log('  Admin login: admin@school.edu / password12');
    console.log('  Services: 3 | People waiting: 3 | Past history: 5 records');
})().catch(function (e) { console.error(e); process.exit(1); });
