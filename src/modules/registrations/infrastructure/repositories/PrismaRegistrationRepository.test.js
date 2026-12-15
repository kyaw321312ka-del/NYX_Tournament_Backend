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
        tournament: { id: 9, title: 'NYX Open', createdBy: 1, publicationStatus: 'published' },
    },
    duplicate = null,
    transactionError = null,
    player = {
        id: 7,
        gender: 'male',
        emailVerifiedAt: new Date(),
        identityDocuments: { verificationStatus: 'approved' },
    },
} = {}) {
    const calls = {
        category: [],
        locks: [],
        players: [],
        duplicates: [],
        status: [],
        create: [],
        notifications: [],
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
            findUnique: async (args) => {
                calls.players.push(args);
                return player;
            },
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
        repository: new PrismaRegistrationRepository(prisma, {
            create: async (_transaction, notification) => calls.notifications.push(notification),
        }),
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
    assert.deepEqual(calls.notifications[0], {
        userId: 1,
        title: 'New tournament registration',
        message: "Player registered for NYX Open - Men's Singles.",
        type: 'REGISTRATION',
        relatedEntityType: 'TOURNAMENT_REGISTRATION',
        relatedEntityId: 21,
    });
    assert.deepEqual(calls.status[0].where, { name: 'pending' });
    assert.match(calls.locks[0].query, /FOR UPDATE/);
    assert.deepEqual(calls.duplicates[0].where.status, {
        is: { name: { in: ['pending', 'confirmed'] } },
    });
    assert.equal(calls.category[0].include.ageGroup, true);
    assert.deepEqual(calls.players[0].select.identityDocuments, {
        select: { verificationStatus: true },
    });
    assert.deepEqual(calls.category[0].include.tournament.select, {
        id: true,
        title: true,
        createdBy: true,
        publicationStatus: true,
    });
});

test('rejects singles enrollment unless identity verification is approved', async (t) => {
    for (const verificationStatus of ['pending', 'rejected', null]) {
        await t.test(verificationStatus || 'missing identity documents', async () => {
            const { repository, calls } = createRepository({
                player: {
                    id: 7,
                    gender: 'male',
                    emailVerifiedAt: new Date(),
                    identityDocuments: verificationStatus
                        ? { verificationStatus }
                        : null,
                },
            });

            await assert.rejects(
                repository.create({ userId: 7, tournamentCategoryId: 3 }),
                (error) => error.statusCode === 403
                    && /Identity verification must be approved/.test(error.message),
            );
            assert.equal(calls.create.length, 0);
            assert.equal(calls.status.length, 0);
        });
    }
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
        player: {
            id: 7,
            gender: 'male',
            emailVerifiedAt: new Date(),
            birthday: null,
            identityDocuments: { verificationStatus: 'approved' },
        },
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

test('rejects or cancels pending registrations and notifies every player in the same transaction', async () => {
    const calls = { update: [], notifications: [] };
    const transaction = {
        $queryRaw: async () => [{ id: 21 }],
        tournamentRegistration: {
            findUnique: async () => ({
                status: { name: 'pending' },
                category: {
                    eventCategory: { name: "Men's Singles" },
                    tournament: { title: 'NYX Open' },
                },
                members: [{ userId: 7 }, { userId: 8 }],
                payments: [],
            }),
            update: async ({ data }) => {
                calls.update.push(data);
                return {
                    id: 21,
                    registeredBy: 7,
                    status: { name: 'rejected' },
                    category: { eventCategory: { name: "Men's Singles" } },
                    creator: { id: 7, name: 'Player A' },
                    members: [],
                    payments: [],
                };
            },
        },
        tournamentRegistrationStatus: {
            upsert: async ({ where }) => ({ id: 9, name: where.name }),
        },
    };
    const repository = new PrismaRegistrationRepository({
        $transaction: async (callback) => callback(transaction),
    }, {
        create: async (_transaction, notification) => calls.notifications.push(notification),
    });

    await repository.updateStatus(21, { status: 'rejected', reason: 'Incomplete payment' });

    assert.deepEqual(calls.update, [{ statusId: 9 }]);
    assert.deepEqual(calls.notifications.map(({ userId }) => userId), [7, 8]);
    assert.ok(calls.notifications.every(({ message, relatedEntityId }) => (
        message === "Your registration for NYX Open - Men's Singles was rejected. Reason: Incomplete payment"
        && relatedEntityId === 21
    )));
});

test('only allows cancellation while a registration is pending', async () => {
    const repository = new PrismaRegistrationRepository({
        $transaction: async (callback) => callback({
            $queryRaw: async () => [{ id: 21 }],
            tournamentRegistration: {
                findUnique: async () => ({ status: { name: 'confirmed' } }),
                update: async () => assert.fail('A confirmed registration must not change status.'),
            },
        }),
    }, { create: async () => assert.fail('A rejected action must not notify.') });

    await assert.rejects(
        repository.updateStatus(21, { status: 'cancelled' }),
        {
            statusCode: 409,
            message: 'Only pending registrations or confirmed registrations with a paid payment can be rejected; only pending registrations can be cancelled.',
        },
    );
});

test('allows admins to reject a confirmed registration with a paid payment', async () => {
    const calls = { update: [], notifications: [] };
    const transaction = {
        $queryRaw: async () => [{ id: 21 }],
        tournamentRegistration: {
            findUnique: async () => ({
                status: { name: 'confirmed' },
                category: {
                    eventCategory: { name: "Men's Singles" },
                    tournament: { title: 'NYX Open' },
                },
                members: [{ userId: 7 }],
                payments: [{ status: 'paid' }],
            }),
            update: async ({ data }) => {
                calls.update.push(data);
                return {
                    id: 21,
                    registeredBy: 7,
                    status: { name: 'rejected' },
                    category: { eventCategory: { name: "Men's Singles" } },
                    creator: { id: 7, name: 'Player A' },
                    members: [],
                    payments: [{ status: 'paid' }],
                };
            },
        },
        tournamentRegistrationStatus: {
            upsert: async ({ where }) => ({ id: 10, name: where.name }),
        },
    };
    const repository = new PrismaRegistrationRepository({
        $transaction: async (callback) => callback(transaction),
    }, {
        create: async (_transaction, notification) => calls.notifications.push(notification),
    });

    await repository.updateStatus(21, {
        status: 'rejected',
        reason: 'Eligibility issue found during review',
    });

    assert.deepEqual(calls.update, [{ statusId: 10 }]);
    assert.deepEqual(calls.notifications.map(({ userId }) => userId), [7]);
    assert.equal(
        calls.notifications[0].message,
        "Your registration for NYX Open - Men's Singles was rejected. Reason: Eligibility issue found during review",
    );
});

test('prevents cancelling a registration while its payment is still submitted', async () => {
    const repository = new PrismaRegistrationRepository({
        $transaction: async (callback) => callback({
            $queryRaw: async () => [{ id: 21 }],
            tournamentRegistration: {
                findUnique: async () => ({
                    status: { name: 'pending' },
                    payments: [{ status: 'submitted' }],
                }),
                update: async () => assert.fail('A registration with a submitted payment must not be changed.'),
            },
        }),
    }, { create: async () => assert.fail('A rejected action must not notify.') });

    await assert.rejects(
        repository.updateStatus(21, { status: 'cancelled' }),
        { statusCode: 409, message: 'Review or reject the submitted payment before changing registration status.' },
    );
});

test('cancels a rejected doubles registration for partner replacement and preserves its payment', async () => {
    const calls = { update: [], notifications: [] };
    const registration = {
        id: 21,
        registeredBy: 7,
        status: { name: 'pending' },
        category: {
            eventCategory: {
                name: 'Mixed Doubles',
                pairingType: 'mixed_doubles',
            },
            tournament: { title: 'NYX Open' },
        },
        members: [{ userId: 7 }, { userId: 8 }],
        payments: [{ status: 'rejected' }],
    };
    const repository = new PrismaRegistrationRepository({
        $transaction: async (callback) => callback({
            $queryRaw: async () => [{ id: 21 }],
            tournamentRegistration: {
                findUnique: async () => registration,
                update: async ({ data }) => {
                    calls.update.push(data);
                    return {
                        ...registration,
                        status: { id: data.statusId, name: 'cancelled' },
                    };
                },
            },
            tournamentRegistrationStatus: {
                upsert: async ({ where }) => ({ id: 9, name: where.name }),
            },
        }),
    }, {
        create: async (_transaction, notification) => calls.notifications.push(notification),
    });

    const cancelled = await repository.cancelRejectedDoublesRegistration(7, 21);

    assert.equal(cancelled.status.name, 'cancelled');
    assert.deepEqual(calls.update, [{ statusId: 9 }]);
    assert.equal(registration.payments[0].status, 'rejected');
    assert.deepEqual(calls.notifications.map(({ userId }) => userId), [7, 8]);
    assert.ok(calls.notifications.every(({ message, relatedEntityId }) => (
        message.includes('cancelled so a new partner can be invited')
        && relatedEntityId === 21
    )));
});

test('rejects partner replacement for other owners, non-doubles, and payments not rejected', async (t) => {
    const validRegistration = {
        id: 21,
        registeredBy: 7,
        status: { name: 'pending' },
        category: {
            eventCategory: { name: 'Mixed Doubles', pairingType: 'mixed_doubles' },
            tournament: { title: 'NYX Open' },
        },
        members: [{ userId: 7 }, { userId: 8 }],
        payments: [{ status: 'rejected' }],
    };
    const makeRepository = (registration) => new PrismaRegistrationRepository({
        $transaction: async (callback) => callback({
            $queryRaw: async () => [{ id: 21 }],
            tournamentRegistration: {
                findUnique: async () => registration,
                update: async () => assert.fail('Invalid partner replacement must not cancel a registration.'),
            },
            tournamentRegistrationStatus: {
                upsert: async () => assert.fail('Invalid partner replacement must not change registration status.'),
            },
        }),
    }, { create: async () => assert.fail('Invalid partner replacement must not notify.') });

    await t.test('does not expose another player registration', async () => {
        await assert.rejects(
            makeRepository(validRegistration).cancelRejectedDoublesRegistration(9, 21),
            { statusCode: 404 },
        );
    });

    await t.test('requires a doubles category', async () => {
        await assert.rejects(
            makeRepository({
                ...validRegistration,
                category: {
                    ...validRegistration.category,
                    eventCategory: { name: "Men's Singles", pairingType: 'singles' },
                },
            }).cancelRejectedDoublesRegistration(7, 21),
            { statusCode: 400 },
        );
    });

    await t.test('requires the latest payment to be rejected', async () => {
        await assert.rejects(
            makeRepository({
                ...validRegistration,
                payments: [{ status: 'submitted' }],
            }).cancelRejectedDoublesRegistration(7, 21),
            { statusCode: 409 },
        );
    });
});

test('lists all admin registrations with a status filter, pagination, and tournament details', async () => {
    const calls = { counts: [] };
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
                        ageGroup: { id: 2, name: 'Under 13', age: 13 },
                        entryFee: '50000.00',
                        tournament: { id: 2, title: 'NYX Open' },
                    },
                    creator: {
                        id: 7,
                        name: 'Player',
                        email: 'player@example.com',
                        profile: { clubName: 'Yangon Club' },
                    },
                    status: { id: 4, name: 'confirmed' },
                    members: [{
                        id: 21,
                        registrationId: 21,
                        userId: 7,
                        user: {
                            id: 7,
                            name: 'Player',
                            email: 'player@example.com',
                            profile: { clubName: 'Yangon Club' },
                        },
                    }],
                    payments: [],
                }];
            },
            count: async (args) => {
                calls.counts.push(args);
                const status = args.where.status?.is?.name;
                return status === undefined
                    ? 100
                    : {
                        pending: 12,
                        confirmed: 8,
                        rejected: 52,
                        cancelled: 28,
                        waitlisted: 0,
                    }[status];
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
    assert.equal(calls.counts.length, 6);
    assert.equal(calls.findMany.skip, 5);
    assert.equal(calls.findMany.take, 5);
    assert.equal(calls.findMany.include.category.include.ageGroup, true);
    assert.deepEqual(
        calls.findMany.include.members.include.user.select.profile,
        { select: { clubName: true } },
    );
    assert.deepEqual(result.statusCounts, {
        pending: 12,
        confirmed: 8,
        rejected: 52,
        cancelled: 28,
        waitlisted: 0,
        all: 100,
    });
    assert.equal(result.pagination.total, 8);
    assert.equal(result.pagination.pageCount, 2);
    assert.equal(result.items[0].toJSON().category.tournament.title, 'NYX Open');
    assert.deepEqual(result.items[0].toJSON().category.ageGroup, {
        id: 2,
        name: 'Under 13',
        age: 13,
    });
    assert.equal(result.items[0].toJSON().members[0].user.clubName, 'Yangon Club');
});

test('lists player registrations they created or joined with category and age-group details', async () => {
    const calls = {};
    const playerId = 8;
    const registration = {
        id: 45,
        tournamentCategoryId: 6,
        registeredBy: 7,
        registeredAt: new Date('2026-12-10T00:00:00Z'),
        status: { id: 2, name: 'confirmed' },
        category: {
            id: 6,
            eventCategory: {
                categoryCode: 'XD',
                name: 'Mixed Doubles',
                pairingType: 'mixed_doubles',
            },
            ageGroup: { id: 3, name: 'Under 17', age: 16 },
            entryFee: '50000.00',
            tournament: { id: 9, title: 'NYX Open' },
        },
        creator: { id: 7, name: 'Partner A' },
        members: [{
            id: 45,
            userId: playerId,
            user: { id: playerId, name: 'Player B', email: 'playerb@example.com' },
        }],
        payments: [],
    };
    const prisma = {
        tournamentRegistration: {
            findMany: async (args) => {
                calls.findMany = args;
                return [registration];
            },
            count: async (args) => {
                calls.count = args;
                return 1;
            },
        },
    };
    const repository = new PrismaRegistrationRepository(prisma);

    const result = await repository.listByUser(playerId, { page: 1, pageSize: 20 });

    const expectedWhere = {
        OR: [
            { registeredBy: playerId },
            { members: { some: { userId: playerId } } },
        ],
    };
    assert.deepEqual(calls.findMany.where, expectedWhere);
    assert.deepEqual(calls.count.where, expectedWhere);
    assert.equal(calls.findMany.include.category.include.ageGroup, true);
    assert.deepEqual(
        result.items[0].toJSON().category,
        {
            id: 6,
            tournamentId: undefined,
            categoryCode: 'XD',
            categoryName: 'Mixed Doubles',
            ageGroup: { id: 3, name: 'Under 17', age: 16 },
            entryFee: '50000.00',
            tournament: { id: 9, title: 'NYX Open' },
        },
    );
    assert.equal(result.items[0].toJSON().status.name, 'confirmed');
    assert.equal(result.pagination.total, 1);
});
