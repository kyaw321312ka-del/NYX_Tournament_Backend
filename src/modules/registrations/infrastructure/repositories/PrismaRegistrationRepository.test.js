const test = require('node:test');
const assert = require('node:assert/strict');
const PrismaRegistrationRepository = require('./PrismaRegistrationRepository');

function createRepository({
    category = {
        id: 3,
        eventCategory: { categoryCode: 'MS', name: "Men's Singles", pairingType: 'singles' },
        ageGroup: null,
        entryStatus: 'open',
        pairingType: 'singles',
        tournament: { publicationStatus: 'published' },
    },
    duplicate = null,
    transactionError = null,
    player = { id: 7, gender: 'male', emailVerifiedAt: new Date() },
} = {}) {
    const calls = {
        category: [],
        locks: [],
        duplicates: [],
        status: [],
        create: [],
    };
    const transaction = {
        tournamentCategory: {
            findUnique: async (args) => {
                calls.category.push(args);
                return category;
            },
        },
        $queryRaw: async (strings, ...values) => {
            const query = strings.join('?');
            calls.locks.push({ query, values });
            return [{ id: values[0] }];
        },
        user: {
            findUnique: async () => player,
        },
        tournamentRegistration: {
            findFirst: async (args) => {
                calls.duplicates.push(args);
                const activeStatuses = args.where.status?.is?.name?.in ?? [];
                return duplicate && activeStatuses.includes(duplicate.status) ? duplicate : null;
            },
            create: async (args) => {
                calls.create.push(args);
                return {
                    id: 21,
                    tournamentCategoryId: args.data.tournamentCategoryId,
                    registeredBy: args.data.registeredBy,
                    statusId: args.data.statusId,
                    registeredAt: new Date('2026-01-01T00:00:00Z'),
                    updatedAt: new Date('2026-01-01T00:00:00Z'),
                    category,
                    creator: { id: args.data.registeredBy, name: 'Player' },
                    status: { id: args.data.statusId, name: 'pending' },
                    members: args.data.members.create.map(({ userId }) => ({
                        id: userId,
                        userId,
                        user: { id: userId, name: `Player ${userId}`, email: `player${userId}@example.com` },
                    })),
                };
            },
        },
        tournamentRegistrationStatus: {
            upsert: async (args) => {
                calls.status.push(args);
                return { id: 4, name: 'pending' };
            },
        },
    };
    const prisma = {
        $transaction: async (callback) => {
            if (transactionError) throw transactionError;
            return callback(transaction);
        },
    };

    return {
        repository: new PrismaRegistrationRepository(prisma),
        calls,
    };
}

test('creates a pending singles registration with the authenticated user as registrant and member', async () => {
    const { repository, calls } = createRepository();

    const registration = await repository.create({
        userId: 7,
        tournamentCategoryId: 3,
    });

    assert.equal(registration.registeredBy, 7);
    assert.equal(registration.status.name, 'pending');
    assert.deepEqual(registration.members.map(({ userId }) => userId), [7]);
    assert.equal(calls.create.length, 1);
    assert.deepEqual(calls.create[0].data.members.create, [{ userId: 7 }]);
    assert.equal(calls.create[0].data.registeredBy, 7);
    assert.deepEqual(calls.status[0].where, { name: 'pending' });
    assert.match(calls.locks[0].query, /FOR UPDATE/);
    assert.deepEqual(calls.duplicates[0].where.status, {
        is: { name: { in: ['pending', 'confirmed'] } },
    });
    assert.equal(calls.category[0].include.ageGroup, true);
});

test('requires a birthday before registering in an age-restricted category', async () => {
    const { repository, calls } = createRepository({
        category: {
            id: 3,
            eventCategory: { categoryCode: 'MS', name: "Men's Singles", pairingType: 'singles' },
            ageGroup: {
                name: 'U12',
            },
            entryStatus: 'open',
            pairingType: 'singles',
            tournament: { publicationStatus: 'published' },
        },
        player: { id: 7, gender: 'male', emailVerifiedAt: new Date(), birthday: null },
    });

    await assert.rejects(
        repository.create({ userId: 7, tournamentCategoryId: 3 }),
        (error) => error.statusCode === 400 && /birthday is required/.test(error.message),
    );
    assert.equal(calls.create.length, 0);
});

test('maps database uniqueness conflicts to a registration conflict response', async () => {
    const { repository } = createRepository({
        transactionError: { code: 'P2002' },
    });

    await assert.rejects(
        repository.create({ userId: 7, tournamentCategoryId: 3 }),
        (error) => error.statusCode === 409 && /already registered/.test(error.message),
    );
});

test('requires a partner invitation rather than allowing a direct doubles registration', async () => {
    const { repository, calls } = createRepository({
        category: {
            id: 3,
            eventCategory: { categoryCode: 'MD', name: "Men's Doubles", pairingType: 'doubles' },
            entryStatus: 'open',
            pairingType: 'doubles',
            tournament: { publicationStatus: 'published' },
        },
    });

    await assert.rejects(
        repository.create({
            userId: 7,
            tournamentCategoryId: 3,
            members: [8],
        }),
        (error) => error.statusCode === 400 && /partner invitation/.test(error.message),
    );
    assert.equal(calls.create.length, 0);
});

test('rejects unpublished, closed, incorrectly sized, and duplicate registrations before creating records', async (t) => {
    const cases = [
        {
            name: 'unpublished tournament',
            category: {
                id: 3,
                eventCategory: { categoryCode: 'MS', name: "Men's Singles", pairingType: 'singles' },
                entryStatus: 'open',
                pairingType: 'singles',
                tournament: { publicationStatus: 'draft' },
            },
            members: [],
            statusCode: 409,
            message: /not published/,
        },
        {
            name: 'closed category',
            category: {
                id: 3,
                eventCategory: { categoryCode: 'MS', name: "Men's Singles", pairingType: 'singles' },
                entryStatus: 'closed',
                pairingType: 'singles',
                tournament: { publicationStatus: 'published' },
            },
            members: [],
            statusCode: 409,
            message: /not open/,
        },
        {
            name: 'singles registration with multiple players',
            category: {
                id: 3,
                eventCategory: { categoryCode: 'MS', name: "Men's Singles", pairingType: 'singles' },
                entryStatus: 'open',
                pairingType: 'singles',
                tournament: { publicationStatus: 'published' },
            },
            members: [8],
            statusCode: 400,
            message: /exactly one player/,
        },
        {
            name: 'doubles category without accepted partner invitation',
            category: {
                id: 3,
                eventCategory: { categoryCode: 'MD', name: "Men's Doubles", pairingType: 'doubles' },
                entryStatus: 'open',
                pairingType: 'doubles',
                tournament: { publicationStatus: 'published' },
            },
            members: [],
            statusCode: 400,
            message: /partner invitation/,
        },
        {
            name: 'player already registered in the category',
            category: {
                id: 3,
                categoryCode: 'MS',
                entryStatus: 'open',
                pairingType: 'singles',
                tournament: { publicationStatus: 'published' },
            },
            duplicate: { id: 15, status: 'pending' },
            members: [],
            statusCode: 409,
            message: /already registered/,
        },
    ];

    for (const scenario of cases) {
        await t.test(scenario.name, async () => {
            const { repository, calls } = createRepository(scenario);

            await assert.rejects(
                repository.create({
                    userId: 7,
                    tournamentCategoryId: 3,
                    members: scenario.members,
                }),
                (error) => error.statusCode === scenario.statusCode && scenario.message.test(error.message),
            );

            assert.equal(calls.create.length, 0);
            assert.equal(calls.status.length, 0);
        });
    }
});

test('allows re-entry after rejected or cancelled registrations', async (t) => {
    for (const previousStatus of ['rejected', 'cancelled']) {
        await t.test(previousStatus, async () => {
            const { repository, calls } = createRepository({
                duplicate: { id: 15, status: previousStatus },
            });

            const registration = await repository.create({
                userId: 7,
                tournamentCategoryId: 3,
            });

            assert.equal(registration.registeredBy, 7);
            assert.equal(calls.create.length, 1);
        });
    }
});

test('lists all admin registrations with a status filter, pagination, and tournament details', async () => {
    const calls = {};
    const prisma = {
        tournamentRegistration: {
            findMany: async (args) => {
                calls.findMany = args;
                return [{
                    id: 21,
                    tournamentCategoryId: 3,
                    registeredBy: 7,
                    statusId: 4,
                    registeredAt: new Date('2026-12-01T00:00:00Z'),
                    updatedAt: new Date('2026-12-01T00:00:00Z'),
                    category: {
                        id: 3,
                        eventCategory: { categoryCode: 'MS', name: "Men's Singles" },
                        entryFee: '50000.00',
                        tournament: { id: 2, title: 'NYX Open' },
                    },
                    creator: { id: 7, name: 'Player', email: 'player@example.com' },
                    status: { id: 4, name: 'confirmed' },
                    members: [{
                        id: 21,
                        registrationId: 21,
                        userId: 7,
                        user: { id: 7, name: 'Player', email: 'player@example.com' },
                    }],
                    payments: [],
                }];
            },
            count: async (args) => {
                calls.count = args;
                return 11;
            },
        },
    };
    const repository = new PrismaRegistrationRepository(prisma);

    const result = await repository.listAdmin({
        status: 'confirmed',
        page: 2,
        pageSize: 5,
    });

    assert.deepEqual(calls.findMany.where, { status: { is: { name: 'confirmed' } } });
    assert.deepEqual(calls.count.where, calls.findMany.where);
    assert.equal(calls.findMany.skip, 5);
    assert.equal(calls.findMany.take, 5);
    assert.equal(result.pagination.total, 11);
    assert.equal(result.pagination.pageCount, 3);
    assert.equal(result.items[0].toJSON().category.tournament.title, 'NYX Open');
});
