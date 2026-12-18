const test = require('node:test');
const assert = require('node:assert/strict');

const createUpstashRedisAdapter = require('./upstashRedisAdapter');

test('adapts cache operations to the Upstash REST client API', async () => {
    const calls = [];
    const client = {
        get: async (key) => {
            calls.push(['get', key]);
            return '{"cached":true}';
        },
        set: async (...args) => {
            calls.push(['set', ...args]);
            return 'OK';
        },
        del: async (...keys) => {
            calls.push(['del', ...keys]);
            return keys.length;
        },
        scan: async (cursor, options) => {
            calls.push(['scan', cursor, options]);
            return ['0', ['tournaments:list:key']];
        },
        exists: async (key) => {
            calls.push(['exists', key]);
            return 1;
        },
    };
    const adapter = createUpstashRedisAdapter(client);

    assert.equal(await adapter.get('cache:key'), '{"cached":true}');
    assert.equal(await adapter.set('cache:key', '{"cached":true}', { EX: 300 }), 'OK');
    assert.equal(await adapter.del(['key:1', 'key:2']), 2);
    assert.deepEqual(await adapter.scan('0', { MATCH: 'tournaments:list:*', COUNT: 100 }), {
        cursor: '0',
        keys: ['tournaments:list:key'],
    });
    assert.equal(await adapter.exists('cache:key'), 1);
    assert.deepEqual(calls, [
        ['get', 'cache:key'],
        ['set', 'cache:key', '{"cached":true}', { ex: 300 }],
        ['del', 'key:1', 'key:2'],
        ['scan', '0', { match: 'tournaments:list:*', count: 100 }],
        ['exists', 'cache:key'],
    ]);
});

test('returns zero without issuing DEL when the key list is empty', async () => {
    const adapter = createUpstashRedisAdapter({
        del: async () => {
            throw new Error('DEL should not be called for an empty list');
        },
    });

    assert.equal(await adapter.del([]), 0);
});
