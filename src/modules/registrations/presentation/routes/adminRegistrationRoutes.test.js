const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const { once } = require('node:events');
const createAdminRegistrationRouter = require('./adminRegistrationRoutes');
const schemas = require('../validators/registrationSchemas');
const errorHandler = require('../../../../shared/middleware/errorHandler');

async function createServer(t, { isAdmin = true } = {}) {
    const app = express();
    app.use(express.json());
    const guards = { authenticate: 0, admin: 0 };
    app.use('/api/admin/tournament-categories', createAdminRegistrationRouter({
        controller: {
            listCategoryPartnerInvitations(req, res) {
                res.json({
                    categoryId: req.validatedParams.categoryId,
                    query: req.validatedQuery,
                });
            },
            listAdmin(req, res) {
                res.json({ query: req.validatedQuery });
            },
            updateStatus(req, res) {
                res.json({ id: req.validatedParams.id, body: req.validatedBody });
            },
        },
        schemas,
        authenticate(req, res, next) {
            guards.authenticate += 1;
            req.auth = { userId: 1 };
            next();
        },
        requireAdmin(req, res, next) {
            guards.admin += 1;
            if (!isAdmin) {
                return res.status(403).json({ success: false });
            }
            return next();
        },
    }));
    app.use('/api/admin', createAdminRegistrationRouter({
        controller: {
            listAdmin(req, res) {
                res.json({ query: req.validatedQuery });
            },
            updateStatus(req, res) {
                res.json({ id: req.validatedParams.id, body: req.validatedBody });
            },
            listCategoryPartnerInvitations(req, res) {
                res.json({
                    categoryId: req.validatedParams.categoryId,
                    query: req.validatedQuery,
                });
            },
        },
        schemas,
        authenticate(req, res, next) {
            guards.authenticate += 1;
            req.auth = { userId: 1 };
            next();
        },
        requireAdmin(req, res, next) {
            guards.admin += 1;
            if (!isAdmin) {
                return res.status(403).json({ success: false });
            }
            return next();
        },
    }));
    app.use(errorHandler);

    const server = http.createServer(app);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    }));
    return {
        url: `http://127.0.0.1:${server.address().port}/api/admin/tournament-categories`,
        adminUrl: `http://127.0.0.1:${server.address().port}/api/admin`,
        guards,
    };
}

test('category invitation history is admin-only and validates pagination and status', async (t) => {
    const { url, guards } = await createServer(t);

    const response = await fetch(`${url}/5/partner-invitations?page=2&pageSize=10&status=accepted`);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
        categoryId: 5,
        query: { page: 2, pageSize: 10, status: 'accepted' },
    });
    assert.deepEqual(guards, { authenticate: 1, admin: 1 });
});

test('category invitation history rejects non-admin users', async (t) => {
    const { url, guards } = await createServer(t, { isAdmin: false });

    const response = await fetch(`${url}/5/partner-invitations`);

    assert.equal(response.status, 403);
    assert.deepEqual(guards, { authenticate: 1, admin: 1 });
});

test('category invitation history rejects unsupported statuses', async (t) => {
    const { url } = await createServer(t);

    const response = await fetch(`${url}/5/partner-invitations?status=unknown`);

    assert.equal(response.status, 400);
});

test('admin registration list validates and applies registration status and pagination', async (t) => {
    const { adminUrl, guards } = await createServer(t);

    const response = await fetch(
        `${adminUrl}/registrations?page=2&pageSize=10&status=waitlisted`,
    );

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
        query: { page: 2, pageSize: 10, status: 'waitlisted' },
    });
    assert.deepEqual(guards, { authenticate: 1, admin: 1 });
});

test('admin registration list rejects unsupported status filters', async (t) => {
    const { adminUrl } = await createServer(t);

    const response = await fetch(`${adminUrl}/registrations?status=unknown`);

    assert.equal(response.status, 400);
});

test('admin can reject or cancel only with a valid status and optional reason', async (t) => {
    const { adminUrl, guards } = await createServer(t);

    const response = await fetch(`${adminUrl}/registrations/21/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'rejected', reason: 'Incomplete payment' }),
    });

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
        id: 21,
        body: { status: 'rejected', reason: 'Incomplete payment' },
    });
    assert.deepEqual(guards, { authenticate: 1, admin: 1 });
});

test('registration status action rejects unsupported status and malformed registration IDs', async (t) => {
    const { adminUrl } = await createServer(t);

    const unsupportedStatus = await fetch(`${adminUrl}/registrations/21/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'confirmed' }),
    });
    const malformedId = await fetch(`${adminUrl}/registrations/nope/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'cancelled' }),
    });

    assert.equal(unsupportedStatus.status, 400);
    assert.equal(malformedId.status, 400);
});

test('only administrators can update registration status', async (t) => {
    const { adminUrl, guards } = await createServer(t, { isAdmin: false });

    const response = await fetch(`${adminUrl}/registrations/21/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'cancelled' }),
    });

    assert.equal(response.status, 403);
    assert.deepEqual(guards, { authenticate: 1, admin: 1 });
});
