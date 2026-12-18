const { createClient } = require('redis');

const redisClient = createClient({
    url: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
});

redisClient.on('connect', () => {
    console.log('Redis: Connecting...');
});

redisClient.on('ready', () => {
    console.log('Redis: Connected and ready');
});

redisClient.on('error', (error) => {
    console.error('Redis Error:', error.message);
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
