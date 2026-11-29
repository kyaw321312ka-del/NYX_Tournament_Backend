const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const { once } = require('node:events');
const createAdminTournamentRouter = require('./adminTournamentRoutes');
const schemas = require('../validators/tournamentSchemas');

test('admin tournament list and detail routes require admin access', async (t) => {
    const calls = [];
    const app = express();
    app.use('/api/admin/tournaments', createAdminTournamentRouter({
        schemas,
        authenticate(req, res, next) {
            calls.push('authenticate');
            req.auth = { userId: 7 };
            next();
        },
        requireAdmin(req, res, next) {
            calls.push('requireAdmin');
            if (req.headers['x-test-role'] !== 'admin') {
                return res.status(403).json({ success: false });
            }
            return next();
        },
        controller: {
            listAdmin(req, res) {
                calls.push(['list', req.validatedQuery]);
                return res.json({
                    success: true,
                    data: [{ id: 4, publicationStatus: 'unpublished' }],
                    pagination: { page: 1, pageSize: 20, total: 1, pageCount: 1 },
                });
            },
            getAdmin(req, res) {
                calls.push(['get', req.validatedParams.id]);
                return res.json({ success: true, data: { id: req.validatedParams.id } });
            },
        },
    }));

    const server = http.createServer(app);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    }));
    const base = `http://127.0.0.1:${server.address().port}/api/admin/tournaments`;

    const forbidden = await fetch(base);
    assert.equal(forbidden.status, 403);

    const headers = { 'x-test-role': 'admin' };
    const list = await fetch(`${base}?page=1&pageSize=20`, { headers });
    assert.equal(list.status, 200);
    assert.equal((await list.json()).data[0].publicationStatus, 'unpublished');

    const detail = await fetch(`${base}/4`, { headers });
    assert.equal(detail.status, 200);
    assert.equal((await detail.json()).data.id, 4);
    assert.deepEqual(calls, [
        'authenticate',
        'requireAdmin',
        'authenticate',
        'requireAdmin',
        ['list', { page: 1, pageSize: 20 }],
        'authenticate',
        'requireAdmin',
        ['get', 4],
    ]);
});
