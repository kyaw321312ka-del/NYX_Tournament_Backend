function createUpstashRedisAdapter(client) {
    return {
        get(key) {
            return client.get(key);
        },

        set(key, value, options = {}) {
            if (options.EX === undefined) {
                return client.set(key, value);
            }

            return client.set(key, value, { ex: options.EX });
        },

        del(keys) {
            const normalizedKeys = Array.isArray(keys) ? keys : [keys];

            if (normalizedKeys.length === 0) {
                return Promise.resolve(0);
            }

            return client.del(...normalizedKeys);
        },

        async scan(cursor, options = {}) {
            const [nextCursor, keys] = await client.scan(cursor, {
                match: options.MATCH,
                count: options.COUNT,
            });

            return {
                cursor: String(nextCursor),
                keys,
            };
        },

        exists(key) {
            return client.exists(key);
        },
    };
}

module.exports = createUpstashRedisAdapter;
