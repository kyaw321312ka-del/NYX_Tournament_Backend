require('dotenv').config();

const app = require('./app');
const { port } = require('./config/server');
const { connectRedis, redisClient } = require('./config/redis');

let server;
let shutdownPromise;

async function startServer() {
    try {
        await connectRedis();
        server = app.listen(port, () => {
            console.log(`Server running at http://localhost:${port}`);
        });
    } catch (error) {
        console.error('Failed to connect to Redis:', error);
        process.exitCode = 1;
        await shutdown('STARTUP FAILURE');
    }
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

        if (redisClient.isOpen) {
            try {
                if (redisClient.isReady) {
                    await redisClient.quit();
                } else {
                    redisClient.destroy();
                }
            } catch (error) {
                console.error('Failed to disconnect from Redis:', error);
                process.exitCode = 1;
            }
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
