const test = require('node:test');
const assert = require('node:assert/strict');
const DeleteTournament = require('./DeleteTournament');

const CACHE_PATTERN = 'tournaments:list:*';

test('deletes tournament and invalidates listing cache', async () => {
    const calls = [];
    const expected = { id: 8 };

    const useCase = new DeleteTournament({
        tournamentRepository: {
            deleteOwned: async (id, userId) => {
                calls.push(['delete', id, userId]);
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
        ['delete', 8, 4],
        ['invalidate', CACHE_PATTERN],
    ]);
});

test('Redis failure does not fail successful deletion', async () => {
    const expected = { id: 8 };

    const useCase = new DeleteTournament({
        tournamentRepository: {
            deleteOwned: async () => expected,
        },
        cacheService: {
            delByPattern: async () => {
                throw new Error('Redis unavailable');
            },
        },
    });

    assert.equal(await useCase.execute(8, 4), expected);
});

test('does not invalidate cache when deletion fails', async () => {
    let invalidated = false;

    const useCase = new DeleteTournament({
        tournamentRepository: {
            deleteOwned: async () => {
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
