const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const { once } = require('node:events');
const createNotificationRouter = require('./notificationRoutes');
const schemas = require('../validators/notificationSchemas');

test('allows authenticated player and administrator accounts and scopes notifications to the user', async (t) => {
    const calls = [];
    const app = express();
    app.use('/api/notifications', createNotificationRouter({
        schemas,
        authenticate(req, res, next) {
            req.auth = { userId: 7 };
            calls.push(['authenticate']);
            next();
        },
        controller: {
            list(req, res) {
                calls.push(['list', req.auth.userId, req.validatedQuery]);
                return res.json({ success: true, data: [], pagination: {} });
            },
            unreadCount(req, res) {
                calls.push(['count', req.auth.userId]);
                return res.json({ success: true, data: { unreadCount: 2 } });
            },
            markAsRead(req, res) {
                calls.push(['read', req.auth.userId, req.validatedParams.id]);
                return res.json({ success: true, data: { isRead: true } });
            },
            markAllAsRead(req, res) {
                calls.push(['read-all', req.auth.userId]);
                return res.json({ success: true, data: { updatedCount: 2 } });
            },
            remove(req, res) {
                calls.push(['delete', req.auth.userId, req.validatedParams.id]);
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
    const base = `http://127.0.0.1:${server.address().port}/api/notifications`;

    assert.equal((await fetch(`${base}?page=2&unreadOnly=true`)).status, 200);
    assert.equal((await fetch(`${base}/unread-count`)).status, 200);
    assert.equal((await fetch(`${base}/4/read`, { method: 'PATCH' })).status, 200);
    assert.equal((await fetch(`${base}/read-all`, { method: 'PATCH' })).status, 200);
    assert.equal((await fetch(`${base}/4`, { method: 'DELETE' })).status, 204);
    assert.equal((await fetch(`${base}/bad/read`, { method: 'PATCH' })).status, 400);
    assert.equal(calls.filter(([name]) => name === 'authenticate').length, 6);
    assert.deepEqual(calls.find(([name]) => name === 'list'), [
        'list',
        7,
        { page: 2, pageSize: 20, unreadOnly: true },
    ]);
    assert.deepEqual(calls.find(([name]) => name === 'read'), ['read', 7, 4]);
    assert.deepEqual(calls.find(([name]) => name === 'delete'), ['delete', 7, 4]);
});
