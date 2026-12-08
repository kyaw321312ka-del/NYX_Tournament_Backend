const {
    httpRequestsTotal,
    httpRequestDuration,
} = require('../../monitoring/metrics');

function getRouteLabel(req) {
    const routePath = req.route?.path;
    if (!routePath) return 'unmatched';

    const normalizedPath = Array.isArray(routePath)
        ? routePath.join('|')
        : routePath;
    return `${req.baseUrl || ''}${normalizedPath}`;
}

function metricsMiddleware(req, res, next) {
    if (req.path === '/metrics') {
        return next();
    }

    const start = process.hrtime.bigint();

    res.on('finish', () => {
        const duration = Number(process.hrtime.bigint() - start) / 1e9;
        const labels = {
            method: req.method,
            route: getRouteLabel(req),
            status_code: String(res.statusCode),
        };

        httpRequestsTotal.inc(labels);
        httpRequestDuration.observe(labels, duration);
    });

    return next();
}

module.exports = metricsMiddleware;
