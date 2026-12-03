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
