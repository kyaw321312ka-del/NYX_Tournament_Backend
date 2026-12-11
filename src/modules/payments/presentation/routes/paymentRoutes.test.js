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
            submitForNewRegistration: (_req, res) => res.sendStatus(204),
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

test('accepts a multipart atomic singles registration and payment submission', async (t) => {
    let submittedBody;
    const app = express();
    app.use('/api', createPaymentRouter({
        controller: {
            submit: (_req, res) => res.sendStatus(204),
            submitForNewRegistration: (req, res) => {
                submittedBody = req.validatedBody;
                res.status(201).json({ success: true });
            },
            listMine: (_req, res) => res.sendStatus(204),
            getMyProof: (_req, res) => res.sendStatus(204),
            listAdmin: (_req, res) => res.sendStatus(204),
            listPending: (_req, res) => res.sendStatus(204),
            getProof: (_req, res) => res.sendStatus(204),
            verify: (_req, res) => res.sendStatus(204),
            reject: (_req, res) => res.sendStatus(204),
        },
        schemas,
        authenticate: (req, _res, next) => {
            req.auth = { userId: 5 };
            next();
        },
        requirePlayer: (_req, _res, next) => next(),
        requireAdmin: (_req, _res, next) => next(),
    }));
    app.use((error, _req, res, _next) => {
        res.status(error.statusCode || 500).json({ message: error.message });
    });

    const server = http.createServer(app);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    }));

    const formData = new FormData();
    formData.append('tournamentCategoryId', '23');
    formData.append('paymentMethodId', '4');
    formData.append('proof', new Blob(['image']), 'proof.png');
    const response = await fetch(
        `http://127.0.0.1:${server.address().port}/api/registrations/payments`,
        {
            method: 'POST',
            headers: { 'Idempotency-Key': 'atomic-submit-1' },
            body: formData,
        },
    );

    const responseBody = await response.json();
    assert.equal(response.status, 201, JSON.stringify(responseBody));
    assert.equal(submittedBody.tournamentCategoryId, 23);
    assert.equal(submittedBody.paymentMethodId, 4);
});

test('limits payment proof submissions to five attempts per player', async (t) => {
    const app = express();
    app.use('/api', createPaymentRouter({
        controller: {
            submit: (_req, res) => res.sendStatus(201),
            submitForNewRegistration: (_req, res) => res.sendStatus(201),
            listMine: (_req, res) => res.sendStatus(204),
            getMyProof: (_req, res) => res.sendStatus(204),
            listAdmin: (_req, res) => res.sendStatus(204),
            listPending: (_req, res) => res.sendStatus(204),
            getProof: (_req, res) => res.sendStatus(204),
            verify: (_req, res) => res.sendStatus(204),
            reject: (_req, res) => res.sendStatus(204),
        },
        schemas,
        authenticate(req, _res, next) {
            req.auth = { userId: Number(req.get('x-player-id') || 1) };
            next();
        },
        requirePlayer: (_req, _res, next) => next(),
        requireAdmin: (_req, _res, next) => next(),
    }));
    app.use((error, _req, res, _next) => {
        res.status(error.statusCode || 500).json({ message: error.message });
    });

    const server = http.createServer(app);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    }));

    const url = `http://127.0.0.1:${server.address().port}/api/registrations/7/payments`;
    const submit = (playerId) => fetch(url, {
        method: 'POST',
        headers: { 'X-Player-Id': String(playerId) },
    });

    for (let attempt = 0; attempt < 5; attempt += 1) {
        assert.equal((await submit(1)).status, 400);
    }

    assert.equal((await submit(1)).status, 429);
    assert.equal((await submit(2)).status, 400);
});
