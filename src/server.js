require('dotenv').config();

const app = require('./app');
const { port } = require('./config/server');
const { connectRedis, disconnectRedis } = require('./config/redis');

const REDIS_STARTUP_TIMEOUT_MS = 3000;
let server;
let shutdownPromise;

async function startServer() {
    let startupTimeout;
    try {
        await Promise.race([
            connectRedis(),
            new Promise((resolve, reject) => {
                startupTimeout = setTimeout(() => {
                    reject(new Error('Redis startup check timed out.'));
                }, REDIS_STARTUP_TIMEOUT_MS);
            }),
        ]);
    } catch (error) {
        console.error('Redis unavailable during startup; continuing without cache:', {
            name: error?.name || 'Error',
            code: error?.code,
        });
    } finally {
        clearTimeout(startupTimeout);
    }

    server = app.listen(port, () => {
        console.log(`Server running at http://localhost:${port}`);
    });
}

function shutdown(signal) {
    if (shutdownPromise) return shutdownPromise;

    console.log(`${signal} received. Closing application.`);
    shutdownPromise = (async () => {
        if (server) {
            try {
                await new Promise((resolve, reject) => {
                    server.close((error) => {
                        if (error) reject(error);
                        else resolve();
                    });
                });
            } catch (error) {
                console.error('Failed to close HTTP server:', error);
                process.exitCode = 1;
            }
        }

        try {
            await disconnectRedis();
        } catch (error) {
            console.error('Failed to disconnect from Redis:', error);
            process.exitCode = 1;
        }

        try {
            const prisma = require('./shared/database/prisma');
            await prisma.$disconnect();
        } catch (error) {
            console.error('Failed to disconnect from database:', error);
            process.exitCode = 1;
        }

        if (process.exitCode !== 1) {
            console.log('Application shut down successfully.');
        }
    })();

    return shutdownPromise;
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

startServer();
