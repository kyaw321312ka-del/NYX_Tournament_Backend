const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const { once } = require('node:events');
const createRegistrationRouter = require('./registrationRoutes');
const schemas = require('../validators/registrationSchemas');

test('limits registration and partner-invitation creation to five attempts per player', async (t) => {
    const app = express();
    app.use(express.json());
    app.use('/api/registrations', createRegistrationRouter({
        controller: {
            listStatuses: (_req, res) => res.sendStatus(204),
            listMine: (_req, res) => res.sendStatus(204),
            cancelRegistrationForPartnerChange: (_req, res) => res.sendStatus(204),
            createPartnerInvitation: (_req, res) => res.sendStatus(201),
            listReceivedInvitations: (_req, res) => res.sendStatus(204),
            listSentInvitations: (_req, res) => res.sendStatus(204),
            acceptPartnerInvitation: (_req, res) => res.sendStatus(204),
            declinePartnerInvitation: (_req, res) => res.sendStatus(204),
            cancelPartnerInvitation: (_req, res) => res.sendStatus(204),
            create: (_req, res) => res.sendStatus(201),
        },
        schemas,
        authenticate(req, _res, next) {
            req.auth = { userId: Number(req.get('x-player-id') || 1) };
            next();
        },
        requirePlayer: (_req, _res, next) => next(),
    }));

    const server = http.createServer(app);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    }));

    const baseUrl = `http://127.0.0.1:${server.address().port}/api/registrations`;
    const sendInvite = (playerId) => fetch(`${baseUrl}/partner-invitations`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Player-Id': String(playerId),
        },
        body: JSON.stringify({
            tournamentCategoryId: 7,
            partnerEmail: 'partner@example.com',
        }),
    });
    const createRegistration = (playerId) => fetch(`${baseUrl}/`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Player-Id': String(playerId),
        },
        body: JSON.stringify({ tournamentCategoryId: 7 }),
    });

    for (let attempt = 0; attempt < 5; attempt += 1) {
        const response = await sendInvite(1);
        assert.equal(response.status, 201);
    }

    assert.equal((await sendInvite(1)).status, 429);
    assert.equal((await createRegistration(1)).status, 429);
    assert.equal((await sendInvite(2)).status, 201);
});
