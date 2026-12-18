const test = require('node:test');
const assert = require('node:assert/strict');
const UpdateTournament = require('./UpdateTournament');

const CACHE_PATTERN = 'tournaments:list:*';

function createCacheService(calls, shouldFail = false) {
    return {
        delByPattern: async (pattern) => {
            calls.push(['invalidate', pattern]);

            if (shouldFail) {
                throw new Error('Redis unavailable');
            }
        },
    };
}

test('updates draft fields and banner, invalidates cache, then removes the replaced banner', async () => {
    const calls = [];
    const tournament = {
        id: 8,
        bannerUrl: '/uploads/tournament-banners/new.png',
    };

    const useCase = new UpdateTournament({
        bannerStorage: {
            save: async () => tournament.bannerUrl,
            remove: async (url) => calls.push(['remove', url]),
        },
        tournamentRepository: {
            updateOwned: async (id, userId, input) => {
                calls.push(['update', id, userId, input]);

                return {
                    tournament,
                    previousBannerUrl: '/uploads/tournament-banners/old.jpg',
                };
            },
        },
        cacheService: createCacheService(calls),
    });

    const result = await useCase.execute(
        8,
        4,
        { title: 'Updated title' },
        { buffer: Buffer.from('banner') },
    );

    assert.equal(result, tournament);

    assert.equal(calls[0][0], 'update');
    assert.equal(calls[0][1], 8);
    assert.equal(calls[0][2], 4);
    assert.equal(calls[0][3].title, 'Updated title');
    assert.equal(calls[0][3].bannerUrl, tournament.bannerUrl);

    assert.deepEqual(calls[1], ['invalidate', CACHE_PATTERN]);
    assert.deepEqual(calls[2], [
        'remove',
        '/uploads/tournament-banners/old.jpg',
    ]);
});

test('Redis invalidation failure does not fail the successful update or remove the new banner', async () => {
    const calls = [];
    const tournament = {
        id: 8,
        bannerUrl: '/uploads/tournament-banners/new.png',
    };

    const useCase = new UpdateTournament({
        bannerStorage: {
            save: async () => tournament.bannerUrl,
            remove: async (url) => calls.push(['remove', url]),
        },
        tournamentRepository: {
            updateOwned: async () => ({
                tournament,
                previousBannerUrl: '/uploads/tournament-banners/old.jpg',
            }),
        },
        cacheService: createCacheService(calls, true),
    });

    const result = await useCase.execute(
        8,
        4,
        { title: 'Updated title' },
        { buffer: Buffer.from('banner') },
    );

    assert.equal(result, tournament);

    assert.deepEqual(calls[0], ['invalidate', CACHE_PATTERN]);
    assert.deepEqual(calls[1], [
        'remove',
        '/uploads/tournament-banners/old.jpg',
    ]);
    assert.equal(
        calls.some((call) => call[1] === tournament.bannerUrl),
        false,
    );
});

test('removes the new banner if the tournament database update fails', async () => {
    const calls = [];
    const newBannerUrl = '/uploads/tournament-banners/new.png';

    const useCase = new UpdateTournament({
        bannerStorage: {
            save: async () => newBannerUrl,
            remove: async (url) => calls.push(['remove', url]),
        },
        tournamentRepository: {
            updateOwned: async () => {
                throw new Error('Database unavailable');
            },
        },
        cacheService: createCacheService(calls),
    });

    await assert.rejects(
        useCase.execute(
            8,
            4,
            { title: 'Updated title' },
            { buffer: Buffer.from('banner') },
        ),
        /Database unavailable/,
    );

    assert.deepEqual(calls, [['remove', newBannerUrl]]);
});

test('keeps JSON update behavior without a banner upload and invalidates cache', async () => {
    const calls = [];
    const tournament = {
        id: 8,
        bannerUrl: null,
    };

    const useCase = new UpdateTournament({
        tournamentRepository: {
            updateOwned: async () => ({
                tournament,
                previousBannerUrl: null,
            }),
        },
        cacheService: createCacheService(calls),
    });

    const result = await useCase.execute(
        8,
        4,
        { title: 'Updated title' },
    );

    assert.equal(result, tournament);
    assert.deepEqual(calls, [['invalidate', CACHE_PATTERN]]);
});
