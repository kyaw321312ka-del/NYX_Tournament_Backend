const test = require('node:test');
const assert = require('node:assert/strict');

const redisConfig = require('../../config/redis');
const { redisClient } = redisConfig;
const { register } = require('../../monitoring/metrics');
const cacheService = require('./CacheService');

function stubRedis(t, methods) {
    const originals = Object.fromEntries(
        Object.keys(methods).map((method) => [method, redisClient[method]]),
    );
    const originalEnsureRedisConnected = redisConfig.ensureRedisConnected;

    for (const [method, implementation] of Object.entries(methods)) {
        redisClient[method] = implementation;
    }
    redisConfig.ensureRedisConnected = async () => {};

    t.after(() => {
        Object.assign(redisClient, originals);
        redisConfig.ensureRedisConnected = originalEnsureRedisConnected;
        cacheService.resetMetrics();
    });

    cacheService.resetMetrics();
}

test('records misses, successful JSON hits, and malformed JSON as an error', async (t) => {
    const values = [null, '{"cached":true}', '{invalid json'];
    stubRedis(t, {
        get: async () => values.shift(),
    });

    assert.equal(await cacheService.get('missing'), null);
    assert.deepEqual(await cacheService.get('valid'), { cached: true });
    await assert.rejects(cacheService.get('malformed'), SyntaxError);

    assert.deepEqual(cacheService.getMetrics(), {
        hits: 1,
        misses: 1,
        sets: 0,
        deletes: 0,
        invalidations: 0,
        invalidationErrors: 0,
        errors: 1,
        totalReads: 2,
        hitRate: 50,
    });
});

test('tracks successful set, delete, invalidation, and exists operations', async (t) => {
    stubRedis(t, {
        set: async () => 'OK',
        del: async (keys) => (Array.isArray(keys) ? keys.length : 1),
        scan: async () => ({
            cursor: '0',
            keys: ['tournament:1', 'tournament:2'],
        }),
        exists: async () => 1,
    });

    await cacheService.set('tournament:1', { id: 1 });
    assert.equal(await cacheService.del('single-key'), 1);
    assert.equal(await cacheService.delByPattern('tournament:*'), 2);
    assert.equal(await cacheService.exists('tournament:1'), true);

    assert.deepEqual(cacheService.getMetrics(), {
        hits: 0,
        misses: 0,
        sets: 1,
        deletes: 3,
        invalidations: 1,
        invalidationErrors: 0,
        errors: 0,
        totalReads: 0,
        hitRate: 0,
    });
});

test('counts pattern invalidation failures separately from other Redis errors', async (t) => {
    stubRedis(t, {
        scan: async () => {
            throw new Error('Redis unavailable');
        },
        get: async () => {
            throw new Error('Redis unavailable');
        },
    });

    await assert.rejects(cacheService.delByPattern('tournament:*'), /Redis unavailable/);
    await assert.rejects(cacheService.get('tournament:1'), /Redis unavailable/);

    assert.deepEqual(cacheService.getMetrics(), {
        hits: 0,
        misses: 0,
        sets: 0,
        deletes: 0,
        invalidations: 0,
        invalidationErrors: 1,
        errors: 1,
        totalReads: 0,
        hitRate: 0,
    });
});

test('bounds time spent waiting for Redis to connect or respond', async (t) => {
    stubRedis(t, {
        get: () => new Promise(() => {}),
    });
    redisConfig.ensureRedisConnected = () => new Promise(() => {});

    await assert.rejects(
        cacheService.get('unavailable'),
        /Redis operation timed out after 3000ms/,
    );

    assert.equal(cacheService.getMetrics().errors, 1);
});

test('exposes cache metrics as gauges in the existing Prometheus registry', async (t) => {
    stubRedis(t, {
        get: async () => null,
    });

    await cacheService.get('missing');

    const metrics = await register.metrics();

    assert.match(metrics, /# TYPE nyx_cache_hits_total gauge/);
    assert.match(metrics, /# TYPE nyx_cache_misses_total gauge/);
    assert.match(metrics, /nyx_cache_misses_total 1(?:\r?\n|$)/);
});
