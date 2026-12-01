const assert = require('node:assert/strict');
const test = require('node:test');
const createIdempotencyMiddleware = require('./createIdempotencyMiddleware');
const executeIdempotently = require('./executeIdempotently');
const HttpError = require('../errors/HttpError');

function createRequest(headers, body = {}, file) {
    const req = {
        method: 'POST',
        originalUrl: '/api/registrations?source=test',
        body,
        file,
        get: (name) => headers[name],
    };
    let error;
    createIdempotencyMiddleware()(req, {}, (nextError) => {
        error = nextError;
    });
    return { req, error };
}

function createMemoryPrisma() {
    const records = new Map();
    let nextId = 1;
    const model = {
        async findUnique({ where }) {
            return records.get(`${where.userId_key.userId}:${where.userId_key.key}`) ?? null;
        },
        async create({ data }) {
            const unique = `${data.userId}:${data.key}`;
            if (records.has(unique)) {
                const error = new Error('Duplicate key');
                error.code = 'P2002';
                throw error;
            }
            const record = { id: nextId++, ...data };
            records.set(unique, record);
            return { id: record.id };
        },
        async update({ where, data }) {
            const match = [...records.entries()].find(([, record]) => record.id === where.id);
            Object.assign(match[1], data);
            return match[1];
        },
        async delete({ where }) {
            records.delete(`${where.userId_key.userId}:${where.userId_key.key}`);
        },
    };
    return {
        idempotencyKey: model,
        async $transaction(operation) {
            return operation({ idempotencyKey: model });
        },
    };
}

test('idempotency middleware validates keys and fingerprints stable request content', () => {
    const first = createRequest({ 'Idempotency-Key': 'registration-123' }, { categoryId: 7, name: 'A' });
    const sameContent = createRequest({ 'Idempotency-Key': 'registration-123' }, { name: 'A', categoryId: 7 });
    const changedContent = createRequest({ 'Idempotency-Key': 'registration-123' }, { categoryId: 8, name: 'A' });
    const invalid = createRequest({ 'Idempotency-Key': 'short' });

    assert.equal(first.error, undefined);
    assert.equal(first.req.idempotency.requestHash, sameContent.req.idempotency.requestHash);
    assert.notEqual(first.req.idempotency.requestHash, changedContent.req.idempotency.requestHash);
    assert.ok(invalid.error instanceof HttpError);
    assert.equal(invalid.error.statusCode, 400);
});

test('idempotency execution replays successful results and rejects a changed request', async () => {
    const prisma = createMemoryPrisma();
    let executionCount = 0;
    const execute = async () => ({ id: ++executionCount });
    const options = {
        userId: 4,
        key: 'registration-123',
        requestHash: 'a'.repeat(64),
        responseStatus: 201,
        execute,
        toResponse: (result) => ({ id: result.id }),
        fromResponse: (response) => response,
    };

    assert.deepEqual(await executeIdempotently(prisma, options), { id: 1 });
    assert.deepEqual(await executeIdempotently(prisma, options), { id: 1 });
    assert.equal(executionCount, 1);
    await assert.rejects(
        executeIdempotently(prisma, { ...options, requestHash: 'b'.repeat(64) }),
        (error) => error instanceof HttpError && error.statusCode === 409,
    );
    assert.equal(executionCount, 1);
});

test('an expired idempotency key can be used for a new attempt', async () => {
    const prisma = createMemoryPrisma();
    let executionCount = 0;
    const options = {
        userId: 4,
        key: 'registration-123',
        requestHash: 'a'.repeat(64),
        responseStatus: 201,
        execute: async () => ({ id: ++executionCount }),
        toResponse: (result) => ({ id: result.id }),
        fromResponse: (response) => response,
    };

    await executeIdempotently(prisma, options);
    const existing = await prisma.idempotencyKey.findUnique({
        where: { userId_key: { userId: 4, key: options.key } },
    });
    existing.expiresAt = new Date(Date.now() - 1000);

    assert.deepEqual(await executeIdempotently(prisma, options), { id: 2 });
    assert.equal(executionCount, 2);
});
