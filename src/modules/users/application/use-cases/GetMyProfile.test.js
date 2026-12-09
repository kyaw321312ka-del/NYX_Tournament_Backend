const test = require('node:test');
const assert = require('node:assert/strict');
const GetMyProfile = require('./GetMyProfile');

test('includes cumulative ranking points in the current account profile', async () => {
    const useCase = new GetMyProfile({
        userRepository: {
            getAccountProfile: async (userId) => {
                assert.equal(userId, 7);
                return {
                    id: 7,
                    name: 'Test Player',
                    email: 'player@example.com',
                    role: { name: 'user' },
                    points: 1250,
                    rankingPosition: 2,
                };
            },
        },
    });

    const profile = await useCase.execute(7);

    assert.equal(profile.points, 1250);
    assert.equal(profile.rankingPosition, 2);
    assert.equal(profile.name, 'Test Player');
});
