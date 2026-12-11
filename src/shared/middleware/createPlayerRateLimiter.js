const rateLimit = require('express-rate-limit');

const PLAYER_ACTION_LIMIT = 5;
const PLAYER_ACTION_WINDOW_MS = 15 * 60 * 1000;

function createPlayerRateLimiter() {
    return rateLimit({
        windowMs: PLAYER_ACTION_WINDOW_MS,
        limit: PLAYER_ACTION_LIMIT,
        keyGenerator: (req) => `player:${req.auth.userId}`,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        handler: (_req, res) => res.status(429).json({
            success: false,
            message: 'Too many enrollment attempts. Please try again in 15 minutes.',
        }),
    });
}

module.exports = createPlayerRateLimiter;
