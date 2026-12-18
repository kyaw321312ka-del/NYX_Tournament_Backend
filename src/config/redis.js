const { createClient } = require('redis');

const redisClient = createClient({
    url: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
});

function redactRedisUrl(value) {
    return String(value).replace(
        /rediss?:\/\/[^\s"'<>]+/gi,
        '[REDACTED REDIS URL]',
    );
}

redisClient.on('connect', () => {
    console.log('Redis: Connecting...');
});

redisClient.on('ready', () => {
    console.log('Redis: Connected and ready');
});

redisClient.on('error', (error) => {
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

redisClient.on('reconnecting', () => {
    console.log('Redis: Reconnecting...');
});

const connectRedis = async () => {
    if (!redisClient.isOpen) {
        await redisClient.connect();
    }
};

module.exports = {
    redisClient,
    connectRedis,
};
