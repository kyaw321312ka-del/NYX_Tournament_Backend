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

const cacheHitsTotal = new client.Gauge({
    name: 'nyx_cache_hits_total',
    help: 'Current process total of successful cache reads.',
    registers: [register],
});

const cacheMissesTotal = new client.Gauge({
    name: 'nyx_cache_misses_total',
    help: 'Current process total of cache misses.',
    registers: [register],
});

const cacheSetsTotal = new client.Gauge({
    name: 'nyx_cache_sets_total',
    help: 'Current process total of successful cache writes.',
    registers: [register],
});

const cacheDeletesTotal = new client.Gauge({
    name: 'nyx_cache_deletes_total',
    help: 'Current process total of deleted cache keys.',
    registers: [register],
});

const cacheInvalidationsTotal = new client.Gauge({
    name: 'nyx_cache_invalidations_total',
    help: 'Current process total of successful cache invalidation operations.',
    registers: [register],
});

const cacheInvalidationErrorsTotal = new client.Gauge({
    name: 'nyx_cache_invalidation_errors_total',
    help: 'Current process total of failed cache invalidation operations.',
    registers: [register],
});

const cacheErrorsTotal = new client.Gauge({
    name: 'nyx_cache_errors_total',
    help: 'Current process total of cache operation errors.',
    registers: [register],
});

module.exports = {
    register,
    httpRequestsTotal,
    httpRequestDuration,
    cacheHitsTotal,
    cacheMissesTotal,
    cacheSetsTotal,
    cacheDeletesTotal,
    cacheInvalidationsTotal,
    cacheInvalidationErrorsTotal,
    cacheErrorsTotal,
};
