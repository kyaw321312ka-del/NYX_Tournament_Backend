const test = require('node:test');
const assert = require('node:assert/strict');
const CreateTournament = require('./CreateTournament');

const tournamentInput = {
    title: 'Banner Test Tournament',
    startDate: '2027-05-10',
    endDate: '2027-05-11',
    venues: [],
    rules: [],
    categories: [],
};

function createCacheService({ shouldFail = false, calls = [] } = {}) {
    return {
        delByPattern: async (pattern) => {
            calls.push(pattern);

            if (shouldFail) {
                throw new Error('Redis unavailable');
            }
        },
    };
}

test('creates a tournament with the banner uploaded in the same request', async () => {
    const calls = [];
    const cacheCalls = [];
    const tournament = {
        id: 8,
        bannerUrl: '/uploads/tournament-banners/banner.jpg',
    };

    const useCase = new CreateTournament({
        bannerStorage: {
            save: async (buffer) => {
                calls.push(['save', buffer]);
                return tournament.bannerUrl;
            },
            remove: async (url) => calls.push(['remove', url]),
        },
        tournamentRepository: {
            create: async (userId, input) => {
                calls.push(['create', userId, input]);
                return tournament;
            },
        },
        cacheService: createCacheService({ calls: cacheCalls }),
    });

    const result = await useCase.execute(
        4,
        tournamentInput,
        { buffer: Buffer.from('banner') },
    );

    assert.equal(result, tournament);
    assert.deepEqual(calls.map(([action]) => action), ['save', 'create']);
    assert.equal(calls[1][1], 4);
    assert.equal(calls[1][2].bannerUrl, tournament.bannerUrl);
    assert.deepEqual(cacheCalls, ['tournaments:list:*']);
});

test('does not fail successful creation when cache invalidation fails', async () => {
    const removed = [];
    const tournament = {
        id: 8,
        bannerUrl: '/uploads/tournament-banners/banner.jpg',
    };

    const useCase = new CreateTournament({
        bannerStorage: {
            save: async () => tournament.bannerUrl,
            remove: async (url) => removed.push(url),
        },
        tournamentRepository: {
            create: async () => tournament,
        },
        cacheService: createCacheService({ shouldFail: true }),
    });

    const result = await useCase.execute(
        4,
        tournamentInput,
        { buffer: Buffer.from('banner') },
    );

    assert.equal(result, tournament);
    assert.deepEqual(removed, []);
});

test('removes uploaded banner if tournament creation fails', async () => {
    const removed = [];
    const useCase = new CreateTournament({
        bannerStorage: {
            save: async () => '/uploads/tournament-banners/banner.jpg',
            remove: async (url) => removed.push(url),
        },
        tournamentRepository: {
            create: async () => {
                throw new Error('Database unavailable');
            },
        },
        cacheService: createCacheService(),
    });

    await assert.rejects(
        useCase.execute(
            4,
            tournamentInput,
            { buffer: Buffer.from('banner') },
        ),
        /Database unavailable/,
    );

    assert.deepEqual(removed, ['/uploads/tournament-banners/banner.jpg']);
});

test('preserves JSON create behavior when no banner file is uploaded', async () => {
    let receivedInput;
    const cacheCalls = [];

    const useCase = new CreateTournament({
        tournamentRepository: {
            create: async (userId, input) => {
                receivedInput = { userId, input };
                return { id: 8, bannerUrl: null };
            },
        },
        cacheService: createCacheService({ calls: cacheCalls }),
    });

    await useCase.execute(4, tournamentInput);

    assert.equal(receivedInput.userId, 4);
    assert.equal(receivedInput.input.bannerUrl, null);
    assert.deepEqual(cacheCalls, ['tournaments:list:*']);
});
