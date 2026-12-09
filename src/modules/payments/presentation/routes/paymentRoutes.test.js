const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const { once } = require('node:events');
const createPaymentRouter = require('./paymentRoutes');
const schemas = require('../validators/paymentSchemas');

test('players can request their own payment proof through the authenticated route', async (t) => {
    const calls = { player: 0, admin: 0, userId: null, paymentId: null };
    const app = express();
    app.use('/api', createPaymentRouter({
        controller: {
            submit: (_req, res) => res.sendStatus(204),
            listMine: (_req, res) => res.sendStatus(204),
            getMyProof: (req, res) => {
                calls.userId = req.auth.userId;
                calls.paymentId = req.validatedParams.id;
                res.type('image/png').send(Buffer.from('proof'));
            },
            listAdmin: (_req, res) => res.sendStatus(204),
            listPending: (_req, res) => res.sendStatus(204),
            getProof: (_req, res) => res.sendStatus(204),
            verify: (_req, res) => res.sendStatus(204),
            reject: (_req, res) => res.sendStatus(204),
        },
        schemas,
        authenticate(req, _res, next) {
            req.auth = { userId: 5 };
            next();
        },
        requirePlayer(_req, _res, next) {
            calls.player += 1;
            next();
        },
        requireAdmin(_req, res, next) {
            calls.admin += 1;
            res.sendStatus(403);
        },
    }));

    const server = http.createServer(app);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    }));

    const response = await fetch(
        `http://127.0.0.1:${server.address().port}/api/payments/11/proof`,
    );

    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/png');
    assert.equal(await response.text(), 'proof');
    assert.deepEqual(calls, {
        player: 1,
        admin: 0,
        userId: 5,
        paymentId: 11,
    });
});
