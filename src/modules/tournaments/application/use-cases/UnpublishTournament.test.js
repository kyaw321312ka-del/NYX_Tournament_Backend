const test = require('node:test');
const assert = require('node:assert/strict');
const UnpublishTournament = require('./UnpublishTournament');

const CACHE_PATTERN = 'tournaments:list:*';

test('unpublishes tournament and invalidates listing cache', async () => {
    const calls = [];
    const expected = { id: 8, status: 'draft' };

    const useCase = new UnpublishTournament({
        tournamentRepository: {
            unpublishOwned: async (id, userId) => {
                calls.push(['unpublish', id, userId]);
                return expected;
            },
        },
        cacheService: {
            delByPattern: async (pattern) => {
                calls.push(['invalidate', pattern]);
            },
        },
    });

    const result = await useCase.execute(8, 4);

    assert.equal(result, expected);
    assert.deepEqual(calls, [
        ['unpublish', 8, 4],
        ['invalidate', CACHE_PATTERN],
    ]);
});

test('Redis failure does not fail successful unpublication', async () => {
    const expected = { id: 8, status: 'draft' };

    const useCase = new UnpublishTournament({
        tournamentRepository: {
            unpublishOwned: async () => expected,
        },
        cacheService: {
            delByPattern: async () => {
                throw new Error('Redis unavailable');
            },
        },
    });

    assert.equal(await useCase.execute(8, 4), expected);
});

test('does not invalidate cache when unpublication fails', async () => {
    let invalidated = false;

    const useCase = new UnpublishTournament({
        tournamentRepository: {
            unpublishOwned: async () => {
                throw new Error('Database unavailable');
            },
        },
        cacheService: {
            delByPattern: async () => {
                invalidated = true;
            },
        },
    });

    await assert.rejects(
        useCase.execute(8, 4),
        /Database unavailable/,
    );

    assert.equal(invalidated, false);
});
