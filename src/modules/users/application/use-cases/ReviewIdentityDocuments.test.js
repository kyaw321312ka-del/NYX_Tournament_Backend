const test = require('node:test');
const assert = require('node:assert/strict');
const ReviewIdentityDocuments = require('./ReviewIdentityDocuments');

test('invalidates verified player pages after a successful review', async () => {
    const calls = [];
    const expected = { userId: 7, verificationStatus: 'approved' };
    const useCase = new ReviewIdentityDocuments({
        userRepository: {
            reviewIdentityDocuments: async (...args) => {
                calls.push(['review', ...args]);
                return expected;
            },
        },
        cacheService: {
            delByPattern: async (pattern) => calls.push(['invalidate', pattern]),
        },
    });

    assert.equal(await useCase.execute(7, 'approved'), expected);
    assert.deepEqual(calls, [
        ['review', 7, 'approved'],
        ['invalidate', 'players:verified:*'],
    ]);
});

test('cache invalidation failure does not fail a completed review', async () => {
    const expected = { userId: 7, verificationStatus: 'approved' };
    const useCase = new ReviewIdentityDocuments({
        userRepository: {
            reviewIdentityDocuments: async () => expected,
        },
        cacheService: {
            delByPattern: async () => {
                throw new Error('Redis unavailable');
            },
        },
    });

    assert.equal(await useCase.execute(7, 'approved'), expected);
});

test('does not invalidate verified player pages when review fails', async () => {
    let invalidated = false;
    const useCase = new ReviewIdentityDocuments({
        userRepository: {
            reviewIdentityDocuments: async () => {
                throw new Error('Database unavailable');
            },
        },
        cacheService: {
            delByPattern: async () => {
                invalidated = true;
            },
        },
    });

    await assert.rejects(useCase.execute(7, 'approved'), /Database unavailable/);
    assert.equal(invalidated, false);
});
