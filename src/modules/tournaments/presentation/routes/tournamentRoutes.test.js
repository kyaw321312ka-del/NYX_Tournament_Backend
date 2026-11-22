const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const { once } = require('node:events');
const createTournamentRouter = require('./tournamentRoutes');
const schemas = require('../validators/tournamentSchemas');

test('unpublish route requires admin middleware and validates the tournament ID', async (t) => {
    const calls = { authenticated: 0, admin: 0, unpublish: 0, id: null };
    const app = express();
    app.use('/api/tournaments', createTournamentRouter({
        schemas,
        authenticate(req, res, next) {
            calls.authenticated += 1;
            req.auth = { userId: 7 };
            next();
        },
        requireAdmin(req, res, next) {
            calls.admin += 1;
            next();
        },
        optionalAuthenticate(req, res, next) {
            next();
        },
        controller: {
            list(req, res) {
                return res.json({ success: true });
            },
            get(req, res) {
                return res.json({ success: true });
            },
            create(req, res) {
                return res.json({ success: true });
            },
            update(req, res) {
                return res.json({ success: true });
            },
            publish(req, res) {
                return res.json({ success: true });
            },
            unpublish(req, res) {
                calls.unpublish += 1;
                calls.id = req.validatedParams.id;
                return res.json({ success: true });
            },
            remove(req, res) {
                return res.status(204).end();
            },
        },
    }));
    app.use((error, req, res, next) => {
        res.status(error.statusCode ?? 500).json({ success: false, message: error.message });
    });

    const server = http.createServer(app);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    }));
    const base = `http://127.0.0.1:${server.address().port}/api/tournaments`;

    const invalid = await fetch(`${base}/not-an-id/unpublish`, { method: 'POST' });
    assert.equal(invalid.status, 400);
    assert.equal(calls.unpublish, 0);

    const response = await fetch(`${base}/4/unpublish`, { method: 'POST' });
    assert.equal(response.status, 200);
    assert.equal(calls.authenticated, 2);
    assert.equal(calls.admin, 2);
    assert.equal(calls.unpublish, 1);
    assert.equal(calls.id, 4);
});
