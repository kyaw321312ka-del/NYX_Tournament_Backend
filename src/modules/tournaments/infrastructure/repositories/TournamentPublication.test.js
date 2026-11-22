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
    const repository = new PrismaTournamentRepository({
        tournament: {
            findUnique: async () => ({
                id: 4,
                createdBy: 7,
                publicationStatus: 'unpublished',
            }),
            update: async (args) => {
                updateArgs = args;
                return { ...tournament, publicationStatus: 'published' };
            },
        },
    });

    const result = await repository.publishOwned(4, 7);

    assert.equal(result.publicationStatus, 'published');
    assert.deepEqual(updateArgs.data, { publicationStatus: 'published' });
});

test('prevents editing an unpublished tournament', async () => {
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
    });

    await assert.rejects(
        repository.updateOwned(4, 7, { description: 'Change after unpublishing' }),
        {
            statusCode: 409,
            message: 'Only draft tournaments can be edited.',
        },
    );
});
