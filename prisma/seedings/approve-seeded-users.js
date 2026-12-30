require('dotenv').config();

const prisma = require('../../src/shared/database/prisma');
const approveSeedUser = require('./approveSeedUser');

const SEEDED_PLAYER_EMAILS = [
    'godnear259@gmail.com',
    'kyaw321312ka@gmail.com',
    'kl2578233@gmail.com',
];

async function approveSeededUsers(database, env) {
    if (env.NODE_ENV === 'production') {
        throw new Error('Seeded users cannot be approved in production.');
    }
    if (env.SEED_TEST_DATA !== 'true') {
        throw new Error('Set SEED_TEST_DATA=true to approve seeded test users.');
    }

    const users = await database.user.findMany({
        where: {
            role: { is: { name: 'user' } },
            OR: [
                { email: { in: SEEDED_PLAYER_EMAILS } },
                { email: { startsWith: 'nyx.seed.player.' } },
                { email: { startsWith: 'nyx.seed.doubles.player.' } },
                { email: { startsWith: 'nyx.seed.tournament.' } },
            ],
        },
        select: { id: true },
    });

    for (const user of users) {
        await approveSeedUser(database, user.id);
    }

    return users.length;
}

if (require.main === module) {
    approveSeededUsers(prisma, process.env)
        .then((count) => {
            console.log(`Approved identity verification for ${count} seeded player account(s).`);
        })
        .catch((error) => {
            console.error('Failed to approve seeded players:', error.message);
            process.exitCode = 1;
        })
        .finally(async () => {
            await prisma.$disconnect();
        });
}

module.exports = approveSeededUsers;
