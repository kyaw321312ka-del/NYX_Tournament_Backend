const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const metricsMiddleware = require('./metricsMiddleware');
const {
    register,
    httpRequestsTotal,
    httpRequestDuration,
} = require('../../monitoring/metrics');

test('records requests using Express route templates instead of URL IDs', async (t) => {
    httpRequestsTotal.reset();
    httpRequestDuration.reset();

    const app = express();
    app.use(metricsMiddleware);
    const router = express.Router();
    router.get('/:id', (_req, res) => res.json({ success: true }));
    app.use('/api/items', router);

    const server = app.listen(0);
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    }));

    const { port } = server.address();
    for (const id of [101, 202]) {
        const response = await fetch(`http://127.0.0.1:${port}/api/items/${id}`);
        assert.equal(response.status, 200);
    }

    const output = await register.metrics();
    assert.match(
        output,
        /nyx_http_requests_total\{method="GET",route="\/api\/items\/:id",status_code="200"\} 2/,
    );
    assert.match(
        output,
        /nyx_http_request_duration_seconds_count\{method="GET",route="\/api\/items\/:id",status_code="200"\} 2/,
    );
    assert.doesNotMatch(output, /route="[^"]*101|route="[^"]*202/);
});
