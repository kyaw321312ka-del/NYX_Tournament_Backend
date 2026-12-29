const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const createUserRouter = require('./userRoutes');
const createPublicPlayerRouter = require('./publicPlayerRoutes');
const ListPublicPlayers = require('../../application/use-cases/ListPublicPlayers');

test('authenticated players can load their own profile at /me', async (t) => {
    let profileUserId;
    const app = express();
    app.use('/api/users', createUserRouter({
        authenticate(req, res, next) {
            req.auth = { userId: 7 };
            next();
        },
        requireAdmin(req, res, next) {
            next();
        },
        getMyProfile: {
            async execute(userId) {
                profileUserId = userId;
                return { id: userId, name: 'Test Player', email: 'player@example.com' };
            },
        },
        updateUserProfile: { execute: async () => ({}) },
        updatePlayerProfileImage: { execute: async () => ({}) },
        updateIdentityDocuments: { execute: async () => ({}) },
        verifyEmailChange: { execute: async () => ({}) },
        reviewIdentityDocuments: { execute: async () => ({}) },
    }));

    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    }));

    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/users/me`, {
        headers: { Authorization: 'Bearer test-token' },
    });

    assert.equal(response.status, 200);
    assert.equal(profileUserId, 7);
    assert.deepEqual(await response.json(), {
        success: true,
        data: { id: 7, name: 'Test Player', email: 'player@example.com' },
    });
});

test('profile update accepts text fields, category IDs, and image uploads together', async (t) => {
    let update;
    const app = express();
    app.use(express.json());
    app.use('/api/users', createUserRouter({
        authenticate(req, res, next) {
            req.auth = { userId: 7 };
            next();
        },
        requireAdmin(req, res, next) {
            next();
        },
        updateUserProfile: {
            async execute(userId, body, files) {
                update = { userId, body, files };
                return { user: { id: userId }, emailVerificationRequired: false, pendingEmail: null };
            },
        },
        updatePlayerProfileImage: { execute: async () => ({}) },
        updateIdentityDocuments: { execute: async () => ({}) },
        verifyEmailChange: { execute: async () => ({}) },
        reviewIdentityDocuments: { execute: async () => ({}) },
    }));
    app.use((error, req, res, next) => {
        res.status(error.statusCode ?? 500).json({ message: error.message });
    });

    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    }));

    const form = new FormData();
    form.set('name', 'Updated Player');
    form.set('gender', 'female');
    form.set('phno', '+959123456789');
    form.set('password', 'new-password');
    form.set('currentPassword', 'current-password');
    form.set('categoryIds', '[1,2]');
    form.set('profileImage', new Blob(['profile'], { type: 'image/png' }), 'profile.png');
    form.set('frontIdImg', new Blob(['front'], { type: 'image/png' }), 'front.png');
    form.set('backIdImg', new Blob(['back'], { type: 'image/png' }), 'back.png');

    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/users/me`, {
        method: 'PATCH',
        headers: { Authorization: 'Bearer test-token' },
        body: form,
    });
    assert.equal(response.status, 200);
    assert.equal(update.userId, 7);
    assert.deepEqual(update.body.categoryIds, [1, 2]);
    assert.equal(update.body.password, 'new-password');
    assert.equal(update.files.profileImage[0].originalname, 'profile.png');
    assert.equal(update.files.frontIdImg[0].originalname, 'front.png');
    assert.equal(update.files.backIdImg[0].originalname, 'back.png');
});

test('admins can approve or reject a user identity-document review', async (t) => {
    let review;
    const app = express();
    app.use(express.json());
    app.use('/api/users', createUserRouter({
        authenticate(req, res, next) {
            req.auth = { userId: 1 };
            next();
        },
        requireAdmin(req, res, next) {
            next();
        },
        updateUserProfile: { execute: async () => ({}) },
        updatePlayerProfileImage: { execute: async () => ({}) },
        updateIdentityDocuments: { execute: async () => ({}) },
        verifyEmailChange: { execute: async () => ({}) },
        reviewIdentityDocuments: {
            async execute(userId, verificationStatus) {
                review = { userId, verificationStatus };
                return {
                    userId,
                    name: 'Test Player',
                    email: 'player@example.com',
                    frontUploaded: true,
                    backUploaded: true,
                    verificationStatus,
                };
            },
        },
    }));
    app.use((error, req, res, next) => {
        res.status(error.statusCode ?? 500).json({ message: error.message });
    });

    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    }));

    const response = await fetch(
        `http://127.0.0.1:${server.address().port}/api/users/23/identity-documents/status`,
        {
            method: 'PATCH',
            headers: {
                Authorization: 'Bearer admin-token',
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ verificationStatus: 'approved' }),
        },
    );

    assert.equal(response.status, 200);
    assert.deepEqual(review, { userId: 23, verificationStatus: 'approved' });
    assert.equal((await response.json()).data.verificationStatus, 'approved');
});

test('serves a paginated public player profile list without authentication', async (t) => {
    let requestedPagination;
    let authenticationCalls = 0;
    const app = express();
    app.use('/api/users', createUserRouter({
        authenticate(req, res, next) {
            authenticationCalls += 1;
            next();
        },
        requireAdmin(req, res, next) {
            next();
        },
        getMyProfile: { execute: async () => ({}) },
        updateUserProfile: { execute: async () => ({}) },
        updatePlayerProfileImage: { execute: async () => ({}) },
        updateIdentityDocuments: { execute: async () => ({}) },
        verifyEmailChange: { execute: async () => ({}) },
        reviewIdentityDocuments: { execute: async () => ({}) },
        listPublicPlayers: {
            async execute(pagination) {
                requestedPagination = pagination;
                return {
                    items: [{
                        id: 4,
                        name: 'Test Player',
                        age: 26,
                        clubName: 'NYX Club',
                        profileImageUrl: '/uploads/player-profiles/test.png',
                    }],
                    pagination: { ...pagination, total: 1, pageCount: 1 },
                };
            },
        },
    }));
    const cache = new Map();
    let publicPlayerListCalls = 0;
    const listPublicPlayers = new ListPublicPlayers({
        userRepository: {
            async listPublicPlayers(pagination) {
                publicPlayerListCalls += 1;
                requestedPagination = pagination;
                return {
                    items: [{
                        id: 4,
                        name: 'Test Player',
                        age: 26,
                        clubName: 'NYX Club',
                        profileImageUrl: '/uploads/player-profiles/test.png',
                    }],
                    pagination: { ...pagination, total: 1, pageCount: 1 },
                };
            },
        },
        cacheService: {
            get: async (key) => cache.get(key) ?? null,
            set: async (key, value) => cache.set(key, value),
        },
    });
    app.use('/api/players', createPublicPlayerRouter({ listPublicPlayers }));
    app.use((error, req, res, next) => {
        res.status(error.statusCode ?? 500).json({ message: error.message });
    });

    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    }));

    const response = await fetch(
        `http://127.0.0.1:${server.address().port}/api/users/players?page=2&pageSize=10`,
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(authenticationCalls, 0);
    assert.deepEqual(requestedPagination, { page: 2, pageSize: 10 });
    assert.deepEqual(body.data, [{
        id: 4,
        name: 'Test Player',
        age: 26,
        clubName: 'NYX Club',
        profileImageUrl: '/uploads/player-profiles/test.png',
    }]);
    assert.deepEqual(body.pagination, {
        page: 2,
        pageSize: 10,
        total: 1,
        pageCount: 1,
    });

    const verifiedResponse = await fetch(
        `http://127.0.0.1:${server.address().port}/api/players/verified?page=1&pageSize=12`,
    );
    const verifiedBody = await verifiedResponse.json();
    assert.equal(verifiedResponse.status, 200);
    assert.deepEqual(requestedPagination, { page: 1, pageSize: 12 });
    assert.equal(verifiedBody.data[0].name, 'Test Player');
    assert.equal(verifiedResponse.headers.get('x-cache-status'), 'MISS');
    assert.equal('cacheStatus' in verifiedBody, false);

    const cachedResponse = await fetch(
        `http://127.0.0.1:${server.address().port}/api/players/verified?page=1&pageSize=12`,
    );
    assert.equal(cachedResponse.status, 200);
    assert.equal(cachedResponse.headers.get('x-cache-status'), 'HIT');
    assert.equal(publicPlayerListCalls, 1);
    assert.deepEqual(await cachedResponse.json(), verifiedBody);
});
