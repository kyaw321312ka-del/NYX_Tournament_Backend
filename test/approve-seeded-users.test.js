const test = require('node:test');
const assert = require('node:assert/strict');
const approveSeededUsers = require('../prisma/seedings/approve-seeded-users');

function createDatabase(users = []) {
    const calls = { identityDocumentUpserts: [] };
    const database = {
        user: {
            findMany: async (args) => {
                calls.findManyArgs = args;
                return users;
            },
        },
        userIdentityDocuments: {
            upsert: async (args) => {
                calls.identityDocumentUpserts.push(args);
                return {};
            },
        },
    };

    return { calls, database };
}

test('requires test-data opt-in and refuses production before database access', async () => {
    const { database, calls } = createDatabase();

    await assert.rejects(
        approveSeededUsers(database, {}),
        /SEED_TEST_DATA=true/,
    );
    await assert.rejects(
        approveSeededUsers(database, { NODE_ENV: 'production', SEED_TEST_DATA: 'true' }),
        /cannot be approved in production/,
    );
    assert.equal(calls.identityDocumentUpserts.length, 0);
});

test('approves identity documents for matching seeded player accounts', async () => {
    const { database, calls } = createDatabase([{ id: 12 }, { id: 34 }]);
    const count = await approveSeededUsers(database, { SEED_TEST_DATA: 'true' });

    assert.equal(count, 2);
    assert.deepEqual(calls.identityDocumentUpserts, [
        {
            where: { userId: 12 },
            create: { userId: 12, verificationStatus: 'approved' },
            update: { verificationStatus: 'approved' },
        },
        {
            where: { userId: 34 },
            create: { userId: 34, verificationStatus: 'approved' },
            update: { verificationStatus: 'approved' },
        },
    ]);
    assert.deepEqual(calls.findManyArgs.where.role, { is: { name: 'user' } });
});
