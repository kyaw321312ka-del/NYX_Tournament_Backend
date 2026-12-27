const test = require('node:test');
const assert = require('node:assert/strict');
const { register, httpRequestsTotal, httpRequestDuration } = require('./metrics');

test('protects the metrics endpoint and serves Prometheus output for a valid token', async (t) => {
    const previousToken = process.env.METRICS_TOKEN;
    process.env.METRICS_TOKEN = 'local-test-metrics-token';
    httpRequestsTotal.reset();
    httpRequestDuration.reset();

    const app = require('../app');
    const server = app.listen(0);
    t.after(async () => {
        await new Promise((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
        });
        if (previousToken === undefined) {
            delete process.env.METRICS_TOKEN;
        } else {
            process.env.METRICS_TOKEN = previousToken;
        }
    });

    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;
    const healthCheck = await fetch(`${baseUrl}/health`);
    assert.equal(healthCheck.status, 200);
    assert.deepEqual(await healthCheck.json(), { status: 'ok' });

    const unauthorized = await fetch(`${baseUrl}/metrics`);
    assert.equal(unauthorized.status, 401);
    await unauthorized.text();

    const invalidToken = await fetch(`${baseUrl}/metrics`, {
        headers: { Authorization: 'Bearer invalid-token' },
    });
    assert.equal(invalidToken.status, 401);
    await invalidToken.text();

    const health = await fetch(baseUrl);
    assert.equal(health.status, 200);
    await health.text();

    const response = await fetch(`${baseUrl}/metrics`, {
        headers: { Authorization: `Bearer ${process.env.METRICS_TOKEN}` },
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/plain/);
    const output = await response.text();
    assert.match(output, /nyx_http_requests_total\{method="GET",route="\/",status_code="200"\} 1/);
    assert.doesNotMatch(output, /route="\/metrics"/);
    assert.match(output, /nyx_process_resident_memory_bytes/);
    assert.equal(register.contentType.includes('text/plain'), true);
});
