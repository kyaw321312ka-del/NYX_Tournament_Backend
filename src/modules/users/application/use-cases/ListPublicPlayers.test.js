const test = require('node:test');
const assert = require('node:assert/strict');
const ListPublicPlayers = require('./ListPublicPlayers');

function createUseCase({ cachedValue = null, getError, setError } = {}) {
    const calls = [];
    const repositoryResult = {
        items: [{ id: 4, name: 'Verified Player' }],
        pagination: { page: 1, pageSize: 12, total: 1, pageCount: 1 },
    };
    const useCase = new ListPublicPlayers({
        userRepository: {
            listPublicPlayers: async (pagination) => {
                calls.push(['list', pagination]);
                return repositoryResult;
            },
        },
        cacheService: {
            get: async (key) => {
                calls.push(['get', key]);
                if (getError) throw getError;
                return cachedValue;
            },
            set: async (key, value, ttl) => {
                calls.push(['set', key, value, ttl]);
                if (setError) throw setError;
            },
        },
    });

    return { useCase, calls, repositoryResult };
}

test('loads verified players from MySQL on a miss and caches by page for five minutes', async () => {
    const { useCase, calls, repositoryResult } = createUseCase();

    const result = await useCase.execute({ page: 1, pageSize: 12 });

    assert.deepEqual(result, { ...repositoryResult, cacheStatus: 'MISS' });
    assert.deepEqual(calls, [
        ['get', 'players:verified:page:1:size:12'],
        ['list', { page: 1, pageSize: 12 }],
        ['set', 'players:verified:page:1:size:12', repositoryResult, 300],
    ]);
});

test('returns cached verified players without querying MySQL', async () => {
    const cachedValue = {
        items: [{ id: 4, name: 'Cached Verified Player' }],
        pagination: { page: 2, pageSize: 12, total: 1, pageCount: 1 },
    };
    const { useCase, calls } = createUseCase({ cachedValue });

    const result = await useCase.execute({ page: 2, pageSize: 12 });

    assert.deepEqual(result, { ...cachedValue, cacheStatus: 'HIT' });
    assert.deepEqual(calls, [['get', 'players:verified:page:2:size:12']]);
});

test('cache read and write failures do not prevent the MySQL result', async () => {
    const { useCase, calls, repositoryResult } = createUseCase({
        getError: new Error('Redis GET failed'),
        setError: new Error('Redis SET failed'),
    });

    const result = await useCase.execute({ page: 1, pageSize: 12 });

    assert.deepEqual(result, { ...repositoryResult, cacheStatus: 'MISS' });
    assert.deepEqual(calls.map(([operation]) => operation), [
        'get',
        'list',
        'set',
    ]);
});
