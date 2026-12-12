const test = require('node:test');
const assert = require('node:assert/strict');
const PrismaTournamentDrawRepository = require('./PrismaTournamentDrawRepository');
const SingleEliminationGenerator = require('../../domain/services/SingleEliminationGenerator');

function createSchedulingRepository({
    match: matchOverrides = {},
    conflicts = [],
    finalizedAt = null,
    drawStatus = 'PUBLISHED',
} = {}) {
    const calls = { history: [], update: [], notifications: [] };
    const match = {
        id: 22,
        drawId: 7,
        roundNumber: 1,
        matchNumber: 1,
        status: 'PENDING',
        result: null,
        scheduledAt: null,
        location: null,
        slots: [
            {
                slotNumber: 1,
                participantId: 31,
                participant: {
                    registration: {
                        members: [{ userId: 7, user: { id: 7, name: 'Player A' } }],
                    },
                },
            },
            {
                slotNumber: 2,
                participantId: 32,
                participant: {
                    registration: {
                        members: [{ userId: 8, user: { id: 8, name: 'Player B' } }],
                    },
                },
            },
        ],
        ...matchOverrides,
    };
    const transaction = {
        $queryRaw: async (strings) => (
            strings.join('').includes('FROM tournament_draw_matches')
                ? conflicts
                : [{ id: 7 }]
        ),
        tournamentDraw: {
            findUnique: async ({ include }) => (include
                ? {
                    id: 7,
                    status: drawStatus,
                    finalizedAt,
                    configurationSnapshot: {},
                    matches: [{ ...match }],
                }
                : {
                    status: drawStatus,
                    finalizedAt,
                    tournamentCategory: {
                        eventCategory: { name: "Men's Singles" },
                        tournament: { title: 'NYX Open' },
                    },
                }),
        },
        tournamentDrawMatch: {
            findFirst: async () => ({ ...match, slots: match.slots }),
            update: async ({ data }) => {
                calls.update.push(data);
                Object.assign(match, data);
                return match;
            },
        },
        tournamentDrawMatchScheduleHistory: {
            create: async ({ data }) => {
                calls.history.push(data);
                return data;
            },
        },
    };
    const prisma = {
        $transaction: (callback) => callback(transaction),
    };
    return {
        calls,
        repository: new PrismaTournamentDrawRepository(
            prisma,
            new SingleEliminationGenerator(),
            { create: async (_transaction, notification) => calls.notifications.push(notification) },
        ),
    };
}

test('lists draw configuration options and saved category configurations', async () => {
    let findUniqueArgs;
    let findManyArgs;
    const prisma = {
        tournamentCategory: {
            findUnique: async (args) => {
                findUniqueArgs = args;
                return {
                    id: 3,
                    drawConfiguration: {
                        id: 9,
                        tournamentCategoryId: 3,
                        drawFormat: 'SINGLE_ELIMINATION',
                        seedingMethod: 'MANUAL',
                        thirdPlaceMatch: false,
                    },
                };
            },
        },
        tournamentDrawConfiguration: {
            findMany: async (args) => {
                findManyArgs = args;
                return [{
                    id: 9,
                    tournamentCategoryId: 3,
                    drawFormat: 'SINGLE_ELIMINATION',
                    seedingMethod: 'MANUAL',
                }];
            },
        },
    };
    const repository = new PrismaTournamentDrawRepository(
        prisma,
        new SingleEliminationGenerator(),
    );

    assert.deepEqual(repository.listConfigurationOptions(), {
        drawFormats: ['SINGLE_ELIMINATION'],
        seedingMethods: ['MANUAL'],
        defaults: {
            drawFormat: 'SINGLE_ELIMINATION',
            seedingMethod: 'MANUAL',
            thirdPlaceMatch: false,
        },
    });
    assert.equal((await repository.getDrawConfiguration(3)).drawFormat, 'SINGLE_ELIMINATION');
    assert.equal(findUniqueArgs.where.id, 3);
    assert.equal((await repository.listDrawConfigurations()).length, 1);
    assert.deepEqual(findManyArgs.orderBy, [{ tournamentCategoryId: 'asc' }, { id: 'asc' }]);
});

test('returns no latest draw for an existing category and 404 for an unknown category', async () => {
    let categoryExists = true;
    const prisma = {
        tournamentCategory: {
            findUnique: async () => (categoryExists ? { id: 3 } : null),
        },
        tournamentDraw: {
            findFirst: async () => null,
        },
    };
    const repository = new PrismaTournamentDrawRepository(
        prisma,
        new SingleEliminationGenerator(),
    );

    assert.equal(await repository.getLatestDraw(3), null);
    categoryExists = false;
    await assert.rejects(repository.getLatestDraw(3), {
        statusCode: 404,
        message: 'Tournament category not found.',
    });
});

test('returns no published draw for an existing category and 404 for an unknown category', async () => {
    let categoryExists = true;
    const prisma = {
        tournamentCategory: {
            findUnique: async () => (categoryExists ? { id: 3 } : null),
        },
        tournamentDraw: {
            findFirst: async () => null,
        },
    };
    const repository = new PrismaTournamentDrawRepository(
        prisma,
        new SingleEliminationGenerator(),
    );

    assert.equal(await repository.getPublishedDraw(3), null);
    categoryExists = false;
    await assert.rejects(repository.getPublishedDraw(3), {
        statusCode: 404,
        message: 'Tournament category not found.',
    });
});

test('manually schedules a playable match and records the admin-selected location', async () => {
    const { calls, repository } = createSchedulingRepository();
    const scheduledAt = '2026-12-15T04:00:00.000Z';

    const draw = await repository.scheduleMatch(7, 22, 1, {
        scheduledAt,
        location: '  Main Sports Complex, Court 1 ',
    }, false);

    assert.equal(draw.toJSON().rounds[0].matches[0].scheduledAt.toISOString(), scheduledAt);
    assert.equal(draw.toJSON().rounds[0].matches[0].location, 'Main Sports Complex, Court 1');
    assert.equal(calls.history.length, 1);
    assert.equal(calls.history[0].changedBy, 1);
    assert.equal(calls.history[0].previousScheduledAt, null);
    assert.equal(calls.history[0].location, 'Main Sports Complex, Court 1');
    assert.deepEqual(calls.notifications.map(({ userId }) => userId), [7, 8]);
    assert.equal(calls.notifications[0].title, 'Match scheduled');
    assert.match(calls.notifications[0].message, /NYX Open - Men's Singles, round 1, match 1/);
});

test('starts a scheduled pending match with both participants assigned', async () => {
    const { calls, repository } = createSchedulingRepository({
        match: { scheduledAt: new Date('2026-12-15T04:00:00Z') },
    });

    const draw = await repository.startMatch(7, 22);

    assert.deepEqual(calls.update, [{ status: 'PLAYING' }]);
    assert.equal(draw.toJSON().rounds[0].matches[0].status, 'PLAYING');
});

test('rejects starting unscheduled, incomplete, non-pending, unpublished, or finalized matches', async () => {
    const invalidCases = [
        { match: {} },
        { match: { scheduledAt: new Date(), slots: [{ participantId: 31 }, { participantId: null }] } },
        { match: { status: 'BYE', scheduledAt: new Date() } },
        { match: { status: 'COMPLETED', scheduledAt: new Date() } },
        { match: { status: 'PLAYING', scheduledAt: new Date() } },
        { match: { scheduledAt: new Date() }, drawStatus: 'DRAFT' },
        { match: { scheduledAt: new Date() }, finalizedAt: new Date() },
    ];

    for (const invalidCase of invalidCases) {
        const { calls, repository } = createSchedulingRepository(invalidCase);
        await assert.rejects(repository.startMatch(7, 22), { statusCode: 409 });
        assert.deepEqual(calls.update, []);
    }
});

test('rescheduling preserves the previous booking and requires a reason', async () => {
    const previousScheduledAt = new Date('2026-12-15T04:00:00Z');
    const { calls, repository } = createSchedulingRepository({
        match: {
            scheduledAt: previousScheduledAt,
            location: 'Main Sports Complex, Court 1',
        },
    });

    await assert.rejects(
        repository.scheduleMatch(7, 22, 1, {
            scheduledAt: '2026-12-15T05:00:00Z',
            location: 'Main Sports Complex, Court 2',
        }, true),
        { statusCode: 400 },
    );
    assert.equal(calls.history.length, 0);

    await repository.scheduleMatch(7, 22, 1, {
        scheduledAt: '2026-12-15T05:00:00Z',
        location: 'Main Sports Complex, Court 2',
        changeReason: 'Original court is unavailable.',
    }, true);

    assert.equal(calls.history.length, 1);
    assert.equal(calls.history[0].previousScheduledAt, previousScheduledAt);
    assert.equal(calls.history[0].previousLocation, 'Main Sports Complex, Court 1');
    assert.equal(calls.history[0].changeReason, 'Original court is unavailable.');
});

test('rejects scheduling bye, incomplete, completed, or conflicting matches', async () => {
    const invalidMatches = [
        { status: 'BYE' },
        { status: 'EMPTY' },
        { status: 'COMPLETED' },
        { slots: [{ participantId: 31 }, { participantId: null }] },
    ];
    for (const match of invalidMatches) {
        const { calls, repository } = createSchedulingRepository({ match });
        await assert.rejects(
            repository.scheduleMatch(7, 22, 1, {
                scheduledAt: '2026-12-15T04:00:00Z',
                location: 'Main Sports Complex, Court 1',
            }, false),
            { statusCode: 409 },
        );
        assert.equal(calls.history.length, 0);
    }

    const { calls, repository } = createSchedulingRepository({
        conflicts: [{ id: 55 }],
    });
    await assert.rejects(
        repository.scheduleMatch(7, 22, 1, {
            scheduledAt: '2026-12-15T04:00:00Z',
            location: 'Main Sports Complex, Court 1',
        }, false),
        { statusCode: 409 },
    );
    assert.equal(calls.history.length, 0);
});

test('does not allow a completed match to be rescheduled', async () => {
    const { calls, repository } = createSchedulingRepository({
        match: {
            status: 'COMPLETED',
            scheduledAt: new Date('2026-12-15T04:00:00Z'),
            location: 'Main Sports Complex',
        },
    });

    await assert.rejects(
        repository.scheduleMatch(7, 22, 1, {
            scheduledAt: '2026-12-15T05:00:00Z',
            location: 'Main Sports Complex',
            changeReason: 'Trying to move a completed match.',
        }, true),
        { statusCode: 409 },
    );
    assert.equal(calls.history.length, 0);
    assert.equal(calls.update.length, 0);
});

test('reads the schedule history for an admin-selected match', async () => {
    let historyQuery;
    const repository = new PrismaTournamentDrawRepository({
        tournamentDrawMatch: {
            findFirst: async ({ where }) => {
                assert.deepEqual(where, { id: 22, drawId: 7 });
                return { id: 22 };
            },
        },
        tournamentDrawMatchScheduleHistory: {
            findMany: async (args) => {
                historyQuery = args;
                return [{ id: 4, matchId: 22, admin: { id: 1, name: 'Admin' } }];
            },
        },
    }, new SingleEliminationGenerator());

    const history = await repository.getMatchScheduleHistory(7, 22);

    assert.deepEqual(historyQuery, {
        where: { matchId: 22 },
        include: { admin: { select: { id: true, name: true } } },
        orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
    });
    assert.equal(history[0].admin.name, 'Admin');
});

test('eligible registrations include member user IDs and club names', async () => {
    const prisma = {
        tournamentCategory: {
            findUnique: async () => ({ id: 30 }),
        },
        tournamentRegistration: {
            findMany: async (args) => {
                assert.equal(args.include.members.include.user.select.profile.select.clubName, true);
                return [{
                    id: 88,
                    registeredAt: new Date('2026-12-01T00:00:00Z'),
                    members: [{
                        user: {
                            id: 92,
                            name: 'NYX Seed WS Player 01',
                            profile: { clubName: 'NYX Tournament Test Players' },
                        },
                    }],
                }];
            },
        },
    };
    const repository = new PrismaTournamentDrawRepository(
        prisma,
        new SingleEliminationGenerator(),
    );

    const result = await repository.listEligibleRegistrations(30);

    assert.deepEqual(result, [{
        id: 88,
        registeredAt: new Date('2026-12-01T00:00:00Z'),
        members: [{
            id: 92,
            name: 'NYX Seed WS Player 01',
            clubName: 'NYX Tournament Test Players',
        }],
    }]);
});

test('creates a power-of-two draft with open positions and match feeders', async () => {
    const calls = { matches: [], slots: [] };
    const record = {
        id: 10,
        tournamentCategoryId: 3,
        version: 1,
        status: 'DRAFT',
        configurationSnapshot: { drawFormat: 'SINGLE_ELIMINATION', bracketSize: 4 },
        participants: [],
        matches: [],
    };
    const transaction = {
        $queryRaw: async () => [{ id: 3 }],
        tournamentRegistration: {
            findMany: async () => [{ id: 11 }, { id: 12 }, { id: 13 }],
        },
        tournamentCategory: {
            findUnique: async () => ({
                pointsToWin: 21,
                winningMargin: 2,
                maxPoints: 30,
                gamesToWin: 2,
                pointTiers: [
                    { position: 1, label: 'Champion', points: 300 },
                    { position: 2, label: 'Runner-up', points: 200 },
                ],
            }),
        },
        tournamentCategory: {
            findUnique: async () => ({
                pointsToWin: 21,
                winningMargin: 2,
                maxPoints: 30,
                gamesToWin: 2,
                pointTiers: [
                    { position: 1, label: 'Champion', points: 300 },
                    { position: 2, label: 'Runner-up', points: 200 },
                ],
            }),
        },
        tournamentDraw: {
            findFirst: async () => null,
            updateMany: async () => ({ count: 0 }),
            create: async ({ data }) => {
                calls.drawData = data;
                return { id: 10 };
            },
            findUnique: async () => record,
        },
        tournamentDrawConfiguration: {
            upsert: async (args) => {
                calls.configuration = args;
                return {};
            },
        },
        tournamentDrawMatch: {
            create: async ({ data }) => {
                const match = { id: calls.matches.length + 100, ...data };
                calls.matches.push(match);
                return { id: match.id };
            },
        },
        tournamentDrawMatchSlot: {
            createMany: async ({ data }) => {
                calls.slots.push(...data);
                return { count: data.length };
            },
        },
    };
    const repository = new PrismaTournamentDrawRepository(
        { $transaction: (callback) => callback(transaction) },
        new SingleEliminationGenerator(),
    );

    const draw = await repository.createDraft(3, {
        drawFormat: 'SINGLE_ELIMINATION',
        seedingMethod: 'MANUAL',
    });

    assert.equal(draw.status, 'DRAFT');
    assert.equal(calls.drawData.configurationSnapshot.bracketSize, 4);
    assert.deepEqual(calls.drawData.configurationSnapshot.eligibleRegistrationIds, [11, 12, 13]);
    assert.equal(calls.drawData.configurationSnapshot.expectedMatchCount, 3);
    assert.deepEqual(calls.drawData.configurationSnapshot.scoringRules, {
        pointsToWin: 21,
        winningMargin: 2,
        maxPoints: 30,
        gamesToWin: 2,
    });
    assert.deepEqual(calls.drawData.configurationSnapshot.pointTiers, [
        { position: 1, label: 'Champion', points: 300 },
        { position: 2, label: 'Runner-up', points: 200 },
    ]);
    assert.equal(calls.matches.length, 3);
    assert.equal(calls.slots.length, 6);
    assert.deepEqual(calls.slots.slice(0, 2).map(({ bracketPosition }) => bracketPosition), [1, 2]);
    assert.deepEqual(calls.slots.slice(4).map(({ sourceMatchId }) => sourceMatchId), [100, 101]);
    assert.equal(calls.configuration.update.drawFormat, 'SINGLE_ELIMINATION');
});

test('prevents creating another draft after results were finalized for the category', async () => {
    const calls = { writes: 0 };
    const transaction = {
        $queryRaw: async () => [{ id: 3 }],
        tournamentDraw: {
            findFirst: async ({ where }) => {
                assert.deepEqual(where, {
                    tournamentCategoryId: 3,
                    finalizedAt: { not: null },
                });
                return { id: 10 };
            },
            updateMany: async () => { calls.writes += 1; },
            create: async () => { calls.writes += 1; },
        },
        tournamentRegistration: {
            findMany: async () => { calls.writes += 1; return []; },
        },
    };
    const repository = new PrismaTournamentDrawRepository(
        { $transaction: (callback) => callback(transaction) },
        new SingleEliminationGenerator(),
    );

    await assert.rejects(
        repository.createDraft(3),
        {
            statusCode: 409,
            message: 'Tournament results have already been finalized for this category. A new draw cannot be created.',
        },
    );
    assert.equal(calls.writes, 0);
});

test('publishes the assigned draw and propagates bye winners to the final', async () => {
    const participants = [
        { id: 21, registrationId: 31 },
        { id: 22, registrationId: 32 },
    ];
    const matches = [
        {
            id: 101,
            roundNumber: 1,
            matchNumber: 1,
            slots: [
                { id: 1001, slotNumber: 1, participantId: 21, sourceMatchId: null },
                { id: 1002, slotNumber: 2, participantId: null, sourceMatchId: null },
            ],
        },
        {
            id: 102,
            roundNumber: 1,
            matchNumber: 2,
            slots: [
                { id: 1003, slotNumber: 1, participantId: 22, sourceMatchId: null },
                { id: 1004, slotNumber: 2, participantId: null, sourceMatchId: null },
            ],
        },
        {
            id: 103,
            roundNumber: 2,
            matchNumber: 1,
            slots: [
                { id: 1005, slotNumber: 1, participantId: null, sourceMatchId: 101 },
                { id: 1006, slotNumber: 2, participantId: null, sourceMatchId: 102 },
            ],
        },
    ];
    const calls = { matches: [], slots: [], drawUpdates: [] };
    let drawReadCount = 0;
    const finalRecord = {
        id: 10,
        tournamentCategoryId: 3,
        version: 1,
        status: 'PUBLISHED',
        participants: [],
        matches: [],
    };
    const transaction = {
        $queryRaw: async () => [{ id: 10 }],
        tournamentDraw: {
            findUnique: async () => {
                drawReadCount += 1;
                return drawReadCount === 1
                    ? {
                        id: 10,
                        tournamentCategoryId: 3,
                        status: 'DRAFT',
                        configurationSnapshot: { bracketSize: 4, expectedMatchCount: 3 },
                        participants,
                        matches,
                    }
                    : finalRecord;
            },
            updateMany: async (args) => {
                calls.drawUpdates.push(['archive', args]);
                return { count: 0 };
            },
            update: async (args) => {
                calls.drawUpdates.push(['publish', args]);
                return finalRecord;
            },
        },
        tournamentRegistration: {
            findMany: async () => [{ id: 31 }, { id: 32 }],
        },
        tournamentDrawMatch: {
            update: async (args) => calls.matches.push(args),
        },
        tournamentDrawMatchSlot: {
            update: async (args) => calls.slots.push(args),
        },
    };
    const repository = new PrismaTournamentDrawRepository(
        { $transaction: (callback) => callback(transaction) },
        new SingleEliminationGenerator(),
    );

    const draw = await repository.publish(10);

    assert.equal(draw.status, 'PUBLISHED');
    assert.deepEqual(calls.matches.map(({ data }) => [data.status, data.winnerParticipantId]), [
        ['BYE', 21],
        ['BYE', 22],
        ['PENDING', null],
    ]);
    assert.deepEqual(calls.slots.map(({ data }) => data.participantId), [21, 22]);
    assert.equal(calls.drawUpdates.at(-1)[1].data.status, 'PUBLISHED');
});

test('replaces draft assignments only with confirmed registrations from its snapshot', async () => {
    const calls = { slotUpdates: [], createdParticipants: [] };
    const finalRecord = {
        id: 10,
        tournamentCategoryId: 3,
        status: 'DRAFT',
        participants: [],
        matches: [],
    };
    const transaction = {
        $queryRaw: async () => [{ id: 10 }],
        tournamentDraw: {
            findUnique: async (args) => (args.select
                ? {
                    id: 10,
                    tournamentCategoryId: 3,
                    status: 'DRAFT',
                    configurationSnapshot: {
                        bracketSize: 4,
                        positionCount: 4,
                        eligibleRegistrationIds: [31, 32, 33],
                        assignmentPositions: [1, 2, 3, 4].map((bracketPosition) => ({
                            bracketPosition,
                            assignable: true,
                        })),
                    },
                }
                : finalRecord),
        },
        tournamentRegistration: {
            findMany: async () => [{ id: 31 }, { id: 32 }],
        },
        tournamentDrawMatchSlot: {
            updateMany: async (args) => calls.slotUpdates.push(args),
        },
        tournamentDrawParticipant: {
            deleteMany: async () => ({ count: 0 }),
            createMany: async ({ data }) => {
                calls.createdParticipants.push(...data);
                return { count: data.length };
            },
            findMany: async () => [
                { id: 41, bracketPosition: 2 },
                { id: 42, bracketPosition: 4 },
            ],
        },
    };
    const repository = new PrismaTournamentDrawRepository(
        { $transaction: (callback) => callback(transaction) },
        new SingleEliminationGenerator(),
    );

    await repository.assignPositions(10, [
        { registrationId: 31, bracketPosition: 2 },
        { registrationId: 32, bracketPosition: 4 },
    ]);

    assert.deepEqual(calls.createdParticipants, [
        { drawId: 10, tournamentCategoryId: 3, registrationId: 31, bracketPosition: 2 },
        { drawId: 10, tournamentCategoryId: 3, registrationId: 32, bracketPosition: 4 },
    ]);
    assert.deepEqual(calls.slotUpdates.slice(1).map(({ where, data }) => [
        where.bracketPosition,
        data.participantId,
    ]), [[2, 41], [4, 42]]);
});

test('rejects duplicate registrations or bracket positions before replacing assignments', async () => {
    let replaced = false;
    const transaction = {
        $queryRaw: async () => [{ id: 10 }],
        tournamentDraw: {
            findUnique: async () => ({
                id: 10,
                status: 'DRAFT',
                configurationSnapshot: {
                    bracketSize: 4,
                    positionCount: 4,
                    eligibleRegistrationIds: [31, 32],
                    assignmentPositions: [1, 2, 3, 4].map((bracketPosition) => ({
                        bracketPosition,
                        assignable: true,
                    })),
                },
            }),
        },
        tournamentDrawMatchSlot: {
            updateMany: async () => { replaced = true; },
        },
    };
    const repository = new PrismaTournamentDrawRepository(
        { $transaction: (callback) => callback(transaction) },
        new SingleEliminationGenerator(),
    );

    await assert.rejects(repository.assignPositions(10, [
        { registrationId: 31, bracketPosition: 1 },
        { registrationId: 31, bracketPosition: 2 },
    ]), { statusCode: 400 });
    assert.equal(replaced, false);
});

test('records valid scores and advances the winner into the next round', async () => {
    const calls = { matchUpdates: [], slotUpdates: [], notifications: [] };
    const matches = [
        {
            id: 91,
            roundNumber: 1,
            matchNumber: 1,
            status: 'PENDING',
            winnerParticipantId: null,
            slots: [
                {
                    id: 901,
                    slotNumber: 1,
                    participantId: 41,
                    sourceMatchId: null,
                    participant: { registration: { members: [{ userId: 7 }] } },
                },
                {
                    id: 902,
                    slotNumber: 2,
                    participantId: 42,
                    sourceMatchId: null,
                    participant: { registration: { members: [{ userId: 8 }] } },
                },
            ],
        },
        {
            id: 92,
            roundNumber: 1,
            matchNumber: 2,
            status: 'EMPTY',
            winnerParticipantId: null,
            slots: [
                { id: 903, slotNumber: 1, participantId: null, sourceMatchId: null },
                { id: 904, slotNumber: 2, participantId: null, sourceMatchId: null },
            ],
        },
        {
            id: 93,
            roundNumber: 2,
            matchNumber: 1,
            status: 'PENDING',
            winnerParticipantId: null,
            slots: [
                { id: 905, slotNumber: 1, participantId: null, sourceMatchId: 91 },
                { id: 906, slotNumber: 2, participantId: null, sourceMatchId: 92 },
            ],
        },
    ];
    const drawRecord = {
        id: 10,
        tournamentCategoryId: 3,
        version: 1,
        status: 'PUBLISHED',
        configurationSnapshot: { drawFormat: 'SINGLE_ELIMINATION' },
        participants: [],
        matches: [],
    };
    const transaction = {
        $queryRaw: async () => [{ id: 10 }],
        tournamentDraw: {
            findUnique: async (args) => (args.select
                ? {
                    id: 10,
                    status: 'PUBLISHED',
                    finalizedAt: null,
                    configurationSnapshot: {
                        scoringRules: {
                            pointsToWin: 21,
                            winningMargin: 2,
                            maxPoints: 30,
                            gamesToWin: 2,
                        },
                    },
                    tournamentCategory: {
                        eventCategory: { name: "Men's Singles" },
                        tournament: { title: 'NYX Open' },
                    },
                }
                : drawRecord),
            update: async () => {},
        },
        tournamentDrawMatch: {
            findFirst: async () => matches[0],
            findMany: async () => matches,
            update: async (args) => {
                calls.matchUpdates.push(args);
                Object.assign(matches.find(({ id }) => id === args.where.id), args.data);
            },
        },
        tournamentDrawMatchSlot: {
            update: async (args) => {
                calls.slotUpdates.push(args);
                for (const match of matches) {
                    const slot = match.slots.find(({ id }) => id === args.where.id);
                    if (slot) Object.assign(slot, args.data);
                }
            },
        },
    };
    const repository = new PrismaTournamentDrawRepository(
        { $transaction: (callback) => callback(transaction) },
        new SingleEliminationGenerator(),
        { create: async (_transaction, notification) => calls.notifications.push(notification) },
    );

    await repository.recordMatchResult(10, 91, [
        { gameNumber: 1, participant1Score: 21, participant2Score: 17 },
        { gameNumber: 2, participant1Score: 21, participant2Score: 19 },
    ]);

    assert.deepEqual(calls.matchUpdates[0].data, {
        status: 'COMPLETED',
        result: {
            games: [
                { gameNumber: 1, participant1Score: 21, participant2Score: 17 },
                { gameNumber: 2, participant1Score: 21, participant2Score: 19 },
            ],
        },
        winnerParticipantId: 41,
    });
    assert.deepEqual(calls.slotUpdates, [{
        where: { id: 905 },
        data: { participantId: 41 },
    }]);
    assert.deepEqual(calls.notifications.map(({ userId }) => userId), [7, 8]);
    assert.equal(calls.notifications[0].title, 'Match result recorded');
    assert.match(calls.notifications[0].message, /Games: 21-17, 21-19/);
    assert.deepEqual(calls.matchUpdates[1], {
        where: { id: 93 },
        data: { status: 'BYE', winnerParticipantId: 41 },
    });
});

test('finalizes a completed draw, awards configured points to every doubles member, and records history', async () => {
    const awardCalls = { created: null, finalizedAt: null };
    const draw = {
        id: 10,
        tournamentCategoryId: 3,
        version: 1,
        status: 'PUBLISHED',
        finalizedAt: null,
        configurationSnapshot: {
            bracketSize: 4,
            thirdPlaceMatch: true,
            pointTiers: [
                { position: 1, label: 'Champion', points: 300 },
                { position: 2, label: 'Runner-up', points: 200 },
                { position: 3, label: 'Third place', points: 150 },
                { position: 4, label: 'Fourth place', points: 100 },
            ],
        },
        participants: [
            { id: 11, registrationId: 101, registration: { members: [{ userId: 1 }, { userId: 5 }] } },
            { id: 12, registrationId: 102, registration: { members: [{ userId: 2 }] } },
            { id: 13, registrationId: 103, registration: { members: [{ userId: 3 }] } },
            { id: 14, registrationId: 104, registration: { members: [{ userId: 4 }] } },
        ],
        matches: [
            {
                id: 91,
                roundNumber: 1,
                status: 'COMPLETED',
                winnerParticipantId: 11,
                slots: [{ participantId: 11 }, { participantId: 12 }],
            },
            {
                id: 92,
                roundNumber: 1,
                status: 'COMPLETED',
                winnerParticipantId: 13,
                slots: [{ participantId: 13 }, { participantId: 14 }],
            },
            {
                id: 93,
                roundNumber: 2,
                status: 'COMPLETED',
                winnerParticipantId: 11,
                slots: [{ participantId: 11 }, { participantId: 13 }],
            },
            {
                id: 94,
                roundNumber: 3,
                matchNumber: 1,
                status: 'COMPLETED',
                winnerParticipantId: 12,
                slots: [{ participantId: 12 }, { participantId: 14 }],
            },
        ],
    };
    const returnedDraw = { ...draw, finalizedAt: new Date('2026-11-20T00:00:00Z') };
    const transaction = {
        $queryRaw: async () => [{ id: 10 }],
        tournamentDraw: {
            findUnique: async (args) => (
                args.include?.tournamentCategory ? returnedDraw : draw
            ),
            update: async ({ data }) => { awardCalls.finalizedAt = data.finalizedAt; },
        },
        tournamentRankingPointAward: {
            findMany: async (args) => {
                if (args.where.userId) return [];
                return awardCalls.created.map((award, index) => ({
                    ...award,
                    id: index + 1,
                    user: { id: award.userId, name: `Player ${award.userId}` },
                }));
            },
            createMany: async ({ data }) => { awardCalls.created = data; },
        },
    };
    const repository = new PrismaTournamentDrawRepository(
        { $transaction: (callback) => callback(transaction) },
        new SingleEliminationGenerator(),
    );

    const result = await repository.finalizeResults(10);

    assert.equal(result.draw.finalizedAt.toISOString(), '2026-11-20T00:00:00.000Z');
    assert.equal(result.rankingPointAwards.length, 5);
    assert.deepEqual(awardCalls.created.map(({ userId, position, points }) => [userId, position, points]), [
        [1, 1, 300],
        [5, 1, 300],
        [3, 2, 200],
        [2, 3, 150],
        [4, 4, 100],
    ]);
    assert.ok(awardCalls.finalizedAt instanceof Date);
});

test('lists persisted ranking point history for the selected category', async () => {
    const repository = new PrismaTournamentDrawRepository({
        tournamentCategory: {
            findUnique: async () => ({ id: 3 }),
        },
        tournamentRankingPointAward: {
            findMany: async ({ where }) => {
                assert.deepEqual(where, { tournamentCategoryId: 3 });
                return [{
                    id: 71,
                    tournamentCategoryId: 3,
                    drawId: 10,
                    registrationId: 31,
                    position: 1,
                    label: 'Champion',
                    points: 300,
                    awardedAt: new Date('2026-11-20T00:00:00Z'),
                    draw: { id: 10, version: 2 },
                    user: { id: 8, name: 'Player One' },
                }];
            },
        },
    }, new SingleEliminationGenerator());

    const awards = await repository.listRankingPointAwards(3);

    assert.deepEqual(awards[0], {
        id: 71,
        tournamentCategoryId: 3,
        drawId: 10,
        drawVersion: 2,
        registrationId: 31,
        player: { id: 8, name: 'Player One' },
        position: 1,
        label: 'Champion',
        points: 300,
        awardedAt: new Date('2026-11-20T00:00:00Z'),
    });
});

test('lists a public leaderboard from the finalized published draw', async () => {
    const repository = new PrismaTournamentDrawRepository({
        tournamentCategory: {
            findUnique: async () => ({ id: 3 }),
        },
        tournamentDraw: {
            findFirst: async ({ where, orderBy }) => {
                assert.deepEqual(where, { tournamentCategoryId: 3, status: 'PUBLISHED' });
                assert.deepEqual(orderBy, { version: 'desc' });
                return {
                    id: 10,
                    version: 2,
                    finalizedAt: new Date('2026-11-20T00:00:00Z'),
                };
            },
        },
        tournamentRankingPointAward: {
            findMany: async ({ where, orderBy, include }) => {
                assert.deepEqual(where, { tournamentCategoryId: 3, drawId: 10 });
                assert.deepEqual(orderBy, [
                    { points: 'desc' },
                    { position: 'asc' },
                    { userId: 'asc' },
                ]);
                assert.deepEqual(include, {
                    user: {
                        select: {
                            id: true,
                            name: true,
                            profile: { select: { profileImageUrl: true } },
                        },
                    },
                });
                return [{
                    registrationId: 31,
                    position: 1,
                    label: 'Champion',
                    points: 300,
                    user: {
                        id: 8,
                        name: 'Player One',
                        profile: { profileImageUrl: '/uploads/player-profiles/player-one.png' },
                    },
                }];
            },
        },
    }, new SingleEliminationGenerator());

    const leaderboard = await repository.getCategoryLeaderboard(3);

    assert.deepEqual(leaderboard, {
        tournamentCategoryId: 3,
        drawId: 10,
        drawVersion: 2,
        finalizedAt: new Date('2026-11-20T00:00:00Z'),
        available: true,
        entries: [{
            player: {
                id: 8,
                name: 'Player One',
                profileImageUrl: '/uploads/player-profiles/player-one.png',
            },
            registrationId: 31,
            position: 1,
            label: 'Champion',
            points: 300,
        }],
    });

    test('aggregates ranking points across categories for the overall leaderboard', async () => {
        const repository = new PrismaTournamentDrawRepository({
            tournamentRankingPointAward: {
                groupBy: async (args) => {
                    assert.deepEqual(args, {
                        by: ['userId'],
                        _sum: { points: true },
                        _count: { _all: true },
                    });
                    return [
                        { userId: 8, _sum: { points: 400 }, _count: { _all: 2 } },
                        { userId: 3, _sum: { points: 250 }, _count: { _all: 1 } },
                        { userId: 5, _sum: { points: 400 }, _count: { _all: 3 } },
                    ];
                },
            },
            user: {
                findMany: async ({ where, select }) => {
                    assert.deepEqual(where, { id: { in: [8, 3, 5] } });
                    assert.deepEqual(select, {
                        id: true,
                        name: true,
                        profile: { select: { profileImageUrl: true } },
                    });
                    return [
                        {
                            id: 8,
                            name: 'Player Eight',
                            profile: { profileImageUrl: '/uploads/player-profiles/player-eight.png' },
                        },
                        { id: 3, name: 'Player Three', profile: null },
                        { id: 5, name: 'Player Five', profile: null },
                    ];
                },
            },
        }, new SingleEliminationGenerator());

        const leaderboard = await repository.getOverallLeaderboard();

        assert.deepEqual(leaderboard, {
            scope: 'overall',
            entries: [
                {
                    position: 1,
                    player: { id: 5, name: 'Player Five', profileImageUrl: null },
                    points: 400,
                    awardCount: 3,
                },
                {
                    position: 1,
                    player: {
                        id: 8,
                        name: 'Player Eight',
                        profileImageUrl: '/uploads/player-profiles/player-eight.png',
                    },
                    points: 400,
                    awardCount: 2,
                },
                {
                    position: 3,
                    player: { id: 3, name: 'Player Three', profileImageUrl: null },
                    points: 250,
                    awardCount: 1,
                },
            ],
        });
    });
});

test('returns an unavailable empty leaderboard before the published draw is finalized', async () => {
    let awardsQueried = false;
    const repository = new PrismaTournamentDrawRepository({
        tournamentCategory: {
            findUnique: async () => ({ id: 3 }),
        },
        tournamentDraw: {
            findFirst: async () => ({
                id: 10,
                version: 2,
                finalizedAt: null,
            }),
        },
        tournamentRankingPointAward: {
            findMany: async () => {
                awardsQueried = true;
                return [];
            },
        },
    }, new SingleEliminationGenerator());

    assert.deepEqual(await repository.getCategoryLeaderboard(3), {
        tournamentCategoryId: 3,
        drawId: 10,
        drawVersion: 2,
        finalizedAt: null,
        available: false,
        entries: [],
    });
    assert.equal(awardsQueried, false);
});

test('returns an unavailable empty leaderboard when no draw has been published', async () => {
    const repository = new PrismaTournamentDrawRepository({
        tournamentCategory: {
            findUnique: async () => ({ id: 3 }),
        },
        tournamentDraw: {
            findFirst: async () => null,
        },
        tournamentRankingPointAward: {
            findMany: async () => {
                assert.fail('Awards should not be queried before a draw is finalized.');
            },
        },
    }, new SingleEliminationGenerator());

    assert.deepEqual(await repository.getCategoryLeaderboard(3), {
        tournamentCategoryId: 3,
        drawId: null,
        drawVersion: null,
        finalizedAt: null,
        available: false,
        entries: [],
    });
});

test('rejects repeated ranking-point finalization', async () => {
    let awardsRead = false;
    const repository = new PrismaTournamentDrawRepository({
        $transaction: (callback) => callback({
            $queryRaw: async () => [{ id: 10 }],
            tournamentDraw: {
                findUnique: async () => ({
                    id: 10,
                    status: 'PUBLISHED',
                    finalizedAt: new Date(),
                }),
            },
            tournamentRankingPointAward: {
                findMany: async () => { awardsRead = true; return []; },
            },
        }),
    }, new SingleEliminationGenerator());

    await assert.rejects(repository.finalizeResults(10), { statusCode: 409 });
    assert.equal(awardsRead, false);
});
