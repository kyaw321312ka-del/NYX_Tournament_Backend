const { Redis } = require('@upstash/redis');
const { createClient } = require('redis');
const createUpstashRedisAdapter = require('./upstashRedisAdapter');

const REDIS_COMMAND_TIMEOUT_MS = 3000;
const REDIS_CONNECT_TIMEOUT_MS = 3000;
const restUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
const restToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
const hasRestConfig = Boolean(restUrl || restToken);

function redactRedisUrl(value) {
    return String(value).replace(
        /rediss?:\/\/[^\s"'<>]+/gi,
        '[REDACTED REDIS URL]',
    );
}

if (hasRestConfig && (!restUrl || !restToken)) {
    throw new Error(
        'Both UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be configured.',
    );
}

if (process.env.NODE_ENV === 'production' && !hasRestConfig) {
    throw new Error(
        'Production requires UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.',
    );
}

let redisClient;
let connectRedis;
let disconnectRedis;
let ensureRedisConnected;

if (hasRestConfig) {
    if (!restUrl.startsWith('https://')) {
        throw new Error('UPSTASH_REDIS_REST_URL must use HTTPS.');
    }

    const upstashClient = new Redis({
        url: restUrl,
        token: restToken,
        automaticDeserialization: false,
        enableTelemetry: false,
        retry: false,
        signal: () => AbortSignal.timeout(REDIS_COMMAND_TIMEOUT_MS),
    });
    redisClient = createUpstashRedisAdapter(upstashClient);
    ensureRedisConnected = async () => {};
    connectRedis = async () => {
        await upstashClient.ping();
        console.log('Upstash Redis REST: Connected and ready');
    };
    disconnectRedis = async () => {};
} else {
    const nodeRedisClient = createClient({
        url: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
        socket: {
            connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
            reconnectStrategy: false,
        },
        commandOptions: {
            timeout: REDIS_COMMAND_TIMEOUT_MS,
            rejectInFlight: true,
        },
    });

    nodeRedisClient.on('connect', () => {
        console.log('Redis: Connecting...');
    });

    nodeRedisClient.on('ready', () => {
        console.log('Redis: Connected and ready');
    });

    nodeRedisClient.on('error', (error) => {
        const cause = error?.cause;
        console.error('Redis Error:', {
            name: error?.name || 'Error',
            message: redactRedisUrl(
                error?.message || String(error) || '(empty error message)',
            ),
            code: error?.code,
            syscall: error?.syscall,
            address: error?.address,
            port: error?.port,
            cause: cause
                ? redactRedisUrl(cause.message || String(cause))
                : undefined,
        });
    });

    nodeRedisClient.on('reconnecting', () => {
        console.log('Redis: Reconnecting...');
    });

    redisClient = nodeRedisClient;
    let connectionPromise;
    ensureRedisConnected = async () => {
        if (nodeRedisClient.isReady) {
            return;
        }

        if (!connectionPromise) {
            connectionPromise = nodeRedisClient.connect().finally(() => {
                connectionPromise = undefined;
            });
        }

        await connectionPromise;
    };
    connectRedis = ensureRedisConnected;
    disconnectRedis = async () => {
        if (!nodeRedisClient.isOpen) {
            return;
        }

        if (nodeRedisClient.isReady) {
            await nodeRedisClient.quit();
        } else {
            nodeRedisClient.destroy();
        }
    };
}

module.exports = {
    redisClient,
    connectRedis,
    disconnectRedis,
    ensureRedisConnected,
    REDIS_COMMAND_TIMEOUT_MS,
};
