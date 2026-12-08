const { register } = require('./metrics');

async function metricsHandler(req, res, next) {
    try {
        res.set('Content-Type', register.contentType);
        res.end(await register.metrics());
    } catch (error) {
        next(error);
    }
}

module.exports = metricsHandler;
