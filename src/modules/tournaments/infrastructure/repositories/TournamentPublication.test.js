const test = require('node:test');
const assert = require('node:assert/strict');
const PrismaTournamentRepository = require('./PrismaTournamentRepository');

const tournament = {
    id: 4,
    createdBy: 7,
    title: 'NYX Open',
    publicationStatus: 'published',
};

test('unpublishes an owned tournament without changing its data', async () => {
    let updateArgs;
    const repository = new PrismaTournamentRepository({
        tournament: {
            findUnique: async () => ({
                id: tournament.id,
                createdBy: tournament.createdBy,
                publicationStatus: 'published',
            }),
            update: async (args) => {
                updateArgs = args;
                return { ...tournament, publicationStatus: 'unpublished' };
            },
        },
    });

    const result = await repository.unpublishOwned(4, 7);

    assert.equal(result.title, tournament.title);
    assert.equal(result.publicationStatus, 'unpublished');
    assert.deepEqual(updateArgs.where, { id: 4 });
    assert.deepEqual(updateArgs.data, { publicationStatus: 'unpublished' });
});

test('rejects unpublishing a tournament that is not published', async () => {
    const repository = new PrismaTournamentRepository({
        tournament: {
            findUnique: async () => ({
                id: 4,
                createdBy: 7,
                publicationStatus: 'unpublished',
            }),
            update: async () => assert.fail('An unpublished tournament must not be updated.'),
        },
    });

    await assert.rejects(
        repository.unpublishOwned(4, 7),
        {
            statusCode: 409,
            message: 'Only published tournaments can be unpublished.',
        },
    );
});

test('hides another owner’s tournament when unpublishing', async () => {
    const repository = new PrismaTournamentRepository({
        tournament: {
            findUnique: async () => ({
                id: 4,
                createdBy: 8,
                publicationStatus: 'published',
            }),
            update: async () => assert.fail('A non-owner must not be able to unpublish.'),
        },
    });

    await assert.rejects(
        repository.unpublishOwned(4, 7),
        { statusCode: 404, message: 'Tournament not found.' },
    );
});

test('republishes an owned unpublished tournament without editing its contents', async () => {
    let updateArgs;
    const notifications = [];
    const repository = new PrismaTournamentRepository({
        tournament: {
            findUnique: async () => ({
                id: 4,
                createdBy: 7,
                publicationStatus: 'unpublished',
            }),
        },
        $transaction: async (callback) => callback({
            tournament: {
                update: async (args) => {
                    updateArgs = args;
                    return { ...tournament, publicationStatus: 'published' };
                },
            },
            tournamentRegistration: {
                findMany: async ({ where }) => {
                    assert.deepEqual(where, {
                        category: { is: { tournamentId: 4 } },
                        status: { is: { name: { in: ['pending', 'confirmed'] } } },
                    });
                    return [{ members: [{ userId: 10 }, { userId: 11 }] }];
                },
            },
        }),
    }, {
        create: async (_transaction, notification) => notifications.push(notification),
    });

    const result = await repository.publishOwned(4, 7);

    assert.equal(result.publicationStatus, 'published');
    assert.deepEqual(updateArgs.data, { publicationStatus: 'published' });
    assert.deepEqual(notifications.map(({ userId }) => userId), [10, 11]);
    assert.ok(notifications.every(({ title, relatedEntityId }) => (
        title === 'Tournament published' && relatedEntityId === 4
    )));
});

test('allows editing an unpublished tournament while keeping it unpublished', async () => {
    let updateData;
    const notifications = [];
    const repository = new PrismaTournamentRepository({
        tournament: {
            findFirst: async () => ({
                id: 4,
                publicationStatus: 'unpublished',
                startDate: new Date('2027-05-10T00:00:00Z'),
                endDate: new Date('2027-05-11T00:00:00Z'),
                bannerUrl: null,
            }),
        },
        $transaction: async (callback) => {
            const result = await callback({
                tournament: {
                    update: async ({ data }) => {
                        updateData = data;
                        return {
                            id: 4,
                            title: tournament.title,
                            description: data.description,
                            publicationStatus: 'unpublished',
                        };
                    },
                },
                tournamentRegistration: {
                    findMany: async () => [{ members: [{ userId: 10 }, { userId: 10 }] }],
                },
            });
            return { tournament: result.tournament, previousBannerUrl: null };
        },
    }, {
        create: async (_transaction, notification) => notifications.push(notification),
    });

    const updated = await repository.updateOwned(4, 7, {
        description: 'Updated while unpublished',
    });

    assert.deepEqual(updateData, { description: 'Updated while unpublished' });
    assert.equal(updated.tournament.description, 'Updated while unpublished');
    assert.deepEqual(notifications.map(({ userId }) => userId), [10]);
    assert.equal(notifications[0].title, 'Tournament updated');
    assert.equal(updated.tournament.publicationStatus, 'unpublished');
});

test('prevents editing a published tournament', async () => {
    const repository = new PrismaTournamentRepository({
        tournament: {
            findFirst: async () => ({
                id: 4,
                publicationStatus: 'published',
                startDate: new Date('2027-05-10T00:00:00Z'),
                endDate: new Date('2027-05-11T00:00:00Z'),
                bannerUrl: null,
            }),
        },
    });

    await assert.rejects(
        repository.updateOwned(4, 7, { description: 'Change while published' }),
        {
            statusCode: 409,
            message: 'Only draft or unpublished tournaments can be edited.',
        },
    );
});
