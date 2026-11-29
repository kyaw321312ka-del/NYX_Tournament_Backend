const test = require('node:test');
const assert = require('node:assert/strict');
const createBlockAdminFromPublic = require('./blockAdminFromPublic');

test('allows anonymous public-route requests', async () => {
    const middleware = createBlockAdminFromPublic({}, () => assert.fail('Authentication should not run.'));
    const req = { get: () => undefined };
    let nextCalled = false;

    await middleware(req, {}, () => { nextCalled = true; });

    assert.equal(nextCalled, true);
});

test('blocks an authenticated administrator from public player routes', async () => {
    const middleware = createBlockAdminFromPublic({
        user: {
            findUnique: async () => ({ role: { name: 'admin' } }),
        },
    }, (req, res, callback) => {
        req.auth = { userId: 1 };
        callback();
    });
    const req = { get: (name) => name === 'authorization' ? 'Bearer admin-token' : undefined };
    let receivedError;

    await middleware(req, {}, (error) => { receivedError = error; });

    assert.equal(receivedError.statusCode, 403);
    assert.equal(receivedError.message, 'Administrators cannot access public player routes.');
});

test('allows authenticated player accounts on public player routes', async () => {
    const middleware = createBlockAdminFromPublic({
        user: {
            findUnique: async () => ({ role: { name: 'user' } }),
        },
    }, (req, res, callback) => {
        req.auth = { userId: 7 };
        callback();
    });
    const req = { get: (name) => name === 'authorization' ? 'Bearer player-token' : undefined };
    let nextCalled = false;

    await middleware(req, {}, (error) => {
        assert.equal(error, undefined);
        nextCalled = true;
    });

    assert.equal(nextCalled, true);
});
