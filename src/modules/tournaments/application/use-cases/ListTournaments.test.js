const test = require('node:test');
const assert = require('node:assert/strict');

const ListTournaments = require('./ListTournaments');
const Tournament = require('../../domain/entities/Tournament');

test('ListTournaments', async (t) => {
    const createDependencies = () => {
        const cache = new Map();

        const cacheService = {
            get: async (key) => cache.get(key) ?? null,
            set: async (key, value) => {
                cache.set(key, value);
            },
        };

        const tournamentRepository = {
            listCalls: [],
            list: async (params) => {
                tournamentRepository.listCalls.push(params);

                return {
                    items: [
                        new Tournament({
                            id: 'tournament-1',
                            title: 'Test Tournament',
                        }),
                    ],
                    pagination: {
                        page: params.page,
                        pageSize: params.pageSize,
                        total: 1,
                        pageCount: 1,
                    },
                };
            },
        };

        return {
            cache,
            cacheService,
            tournamentRepository,
            useCase: new ListTournaments({
                tournamentRepository,
                cacheService,
            }),
        };
    };

    await t.test('cache miss queries repository and stores result', async () => {
        const { useCase, tournamentRepository, cache } =
            createDependencies();

        const result = await useCase.execute();

        assert.equal(tournamentRepository.listCalls.length, 1);
        assert.equal(result.items.length, 1);
        assert.equal(result.items[0].id, 'tournament-1');
        assert.equal(result.cacheStatus, 'MISS');

        assert.equal(cache.size, 1);
    });

    await t.test('cache hit does not query repository again', async () => {
        const { useCase, tournamentRepository } = createDependencies();

        await useCase.execute();
        const secondResult = await useCase.execute();

        assert.equal(tournamentRepository.listCalls.length, 1);
        assert.equal(secondResult.items.length, 1);
        assert.ok(secondResult.items[0] instanceof Tournament);
        assert.equal(secondResult.cacheStatus, 'HIT');
    });

    await t.test('cache read failure falls back to the repository', async () => {
        const { useCase, tournamentRepository, cacheService } =
            createDependencies();
        cacheService.get = async () => {
            throw new Error('Redis unavailable');
        };

        const result = await useCase.execute();

        assert.equal(tournamentRepository.listCalls.length, 1);
        assert.equal(result.items[0].id, 'tournament-1');
        assert.equal(result.cacheStatus, 'MISS');
    });

    await t.test('cache write failure still returns the repository result', async () => {
        const { useCase, tournamentRepository, cacheService } =
            createDependencies();
        cacheService.set = async () => {
            throw new Error('Redis unavailable');
        };

        const result = await useCase.execute();

        assert.equal(tournamentRepository.listCalls.length, 1);
        assert.equal(result.items[0].id, 'tournament-1');
        assert.equal(result.cacheStatus, 'MISS');
    });

    await t.test('different users use separate cache entries', async () => {
        const { useCase, tournamentRepository } = createDependencies();

        await useCase.execute({ userId: null });
        await useCase.execute({ userId: 'user-1' });
        await useCase.execute({ userId: 'user-2' });

        assert.equal(tournamentRepository.listCalls.length, 3);
    });

    await t.test('different pagination uses separate cache entries', async () => {
        const { useCase, tournamentRepository } = createDependencies();

        await useCase.execute({ page: 1, pageSize: 20 });
        await useCase.execute({ page: 2, pageSize: 20 });
        await useCase.execute({ page: 1, pageSize: 10 });

        assert.equal(tournamentRepository.listCalls.length, 3);
    });
});
