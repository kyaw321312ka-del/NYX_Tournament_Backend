const client = require('@prometheus-io/client');

const register = new client.Registry();

client.collectDefaultMetrics({
    register,
    prefix: 'nyx_',
});

const httpRequestsTotal = new client.Counter({
    name: 'nyx_http_requests_total',
    help: 'Total number of completed HTTP requests.',
    labelNames: ['method', 'route', 'status_code'],
    registers: [register],
});

const httpRequestDuration = new client.Histogram({
    name: 'nyx_http_request_duration_seconds',
    help: 'HTTP request duration in seconds.',
    labelNames: ['method', 'route', 'status_code'],
    buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5],
    registers: [register],
});

module.exports = {
    register,
    httpRequestsTotal,
    httpRequestDuration,
};
