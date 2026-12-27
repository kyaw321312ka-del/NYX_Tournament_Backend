const redisConfig = require('../../config/redis');
const { redisClient } = redisConfig;
const {
    cacheHitsTotal,
    cacheMissesTotal,
    cacheSetsTotal,
    cacheDeletesTotal,
    cacheInvalidationsTotal,
    cacheInvalidationErrorsTotal,
    cacheErrorsTotal,
} = require('../../monitoring/metrics');

class CacheService {
    constructor() {
        this.metrics = {
            hits: 0,
            misses: 0,
            sets: 0,
            deletes: 0,
            invalidations: 0,
            invalidationErrors: 0,
            errors: 0,
        };
    }

    syncPrometheusMetrics() {
        try {
            cacheHitsTotal.set(this.metrics.hits);
            cacheMissesTotal.set(this.metrics.misses);
            cacheSetsTotal.set(this.metrics.sets);
            cacheDeletesTotal.set(this.metrics.deletes);
            cacheInvalidationsTotal.set(this.metrics.invalidations);
            cacheInvalidationErrorsTotal.set(this.metrics.invalidationErrors);
            cacheErrorsTotal.set(this.metrics.errors);
        } catch (error) {
            console.error('Failed to synchronize cache metrics with Prometheus:', error);
        }
    }

    async get(key) {
        try {
            const cachedData = await this.executeRedisCommand(
                () => redisClient.get(key),
            );

            if (cachedData === null) {
                this.metrics.misses++;
                this.syncPrometheusMetrics();
                return null;
            }

            const value = JSON.parse(cachedData);
            this.metrics.hits++;
            this.syncPrometheusMetrics();

            return value;
        } catch (error) {
            this.metrics.errors++;
            this.syncPrometheusMetrics();
            throw error;
        }
    }

    async set(key, value, ttlSeconds = 300) {
        try {
            const serializedData = JSON.stringify(value);

            await this.executeRedisCommand(
                () => redisClient.set(key, serializedData, {
                    EX: ttlSeconds,
                }),
            );

            this.metrics.sets++;
            this.syncPrometheusMetrics();
        } catch (error) {
            this.metrics.errors++;
            this.syncPrometheusMetrics();
            throw error;
        }
    }

    async del(key) {
        try {
            const deletedCount = await this.executeRedisCommand(
                () => redisClient.del(key),
            );

            this.metrics.deletes += deletedCount;
            this.syncPrometheusMetrics();

            return deletedCount;
        } catch (error) {
            this.metrics.errors++;
            this.syncPrometheusMetrics();
            throw error;
        }
    }

    async delByPattern(pattern) {
        try {
            let cursor = '0';
            let deletedCount = 0;

            do {
                const result = await this.executeRedisCommand(
                    () => redisClient.scan(cursor, {
                        MATCH: pattern,
                        COUNT: 100,
                    }),
                );

                cursor = result.cursor;

                if (result.keys.length > 0) {
                    deletedCount += await this.executeRedisCommand(
                        () => redisClient.del(result.keys),
                    );
                }
            } while (cursor !== '0');

            this.metrics.deletes += deletedCount;
            this.metrics.invalidations++;
            this.syncPrometheusMetrics();

            return deletedCount;
        } catch (error) {
            this.metrics.invalidationErrors++;
            this.syncPrometheusMetrics();
            throw error;
        }
    }

    async exists(key) {
        try {
            return (await this.executeRedisCommand(
                () => redisClient.exists(key),
            )) === 1;
        } catch (error) {
            this.metrics.errors++;
            this.syncPrometheusMetrics();
            throw error;
        }
    }

    async executeRedisCommand(command) {
        let timeout;

        try {
            return await Promise.race([
                (async () => {
                    await redisConfig.ensureRedisConnected();
                    return command();
                })(),
                new Promise((resolve, reject) => {
                    timeout = setTimeout(() => {
                        reject(new Error(
                            `Redis operation timed out after ${redisConfig.REDIS_COMMAND_TIMEOUT_MS}ms.`,
                        ));
                    }, redisConfig.REDIS_COMMAND_TIMEOUT_MS);
                }),
            ]);
        } finally {
            clearTimeout(timeout);
        }
    }

    getMetrics() {
        const { hits, misses } = this.metrics;
        const totalReads = hits + misses;

        return {
            ...this.metrics,
            totalReads,
            hitRate: totalReads === 0
                ? 0
                : Number(((hits / totalReads) * 100).toFixed(2)),
        };
    }

    resetMetrics() {
        for (const key of Object.keys(this.metrics)) {
            this.metrics[key] = 0;
        }
        this.syncPrometheusMetrics();
    }
}

module.exports = new CacheService();
