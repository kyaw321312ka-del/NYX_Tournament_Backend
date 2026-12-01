const HttpError = require('../errors/HttpError');

const KEY_TTL_MS = 24 * 60 * 60 * 1000;

function conflict(message) {
    throw new HttpError(409, message);
}

function readExisting(existing, requestHash, fromResponse) {
    if (existing.requestHash !== requestHash) {
        conflict('This Idempotency-Key was already used with a different request.');
    }
    if (existing.status !== 'COMPLETED' || !existing.responseBody) {
        conflict('This request with the Idempotency-Key is still processing. Retry shortly.');
    }
    return fromResponse(existing.responseBody);
}

async function executeIdempotently(prisma, {
    userId,
    key,
    requestHash,
    responseStatus,
    execute,
    toResponse,
    fromResponse,
}) {
    const ownerId = Number(userId);
    const uniqueWhere = { userId_key: { userId: ownerId, key } };

    try {
        return await prisma.$transaction(async (transaction) => {
            const existing = await transaction.idempotencyKey.findUnique({
                where: uniqueWhere,
            });
            if (existing && existing.expiresAt > new Date()) {
                return readExisting(existing, requestHash, fromResponse);
            }
            if (existing) {
                await transaction.idempotencyKey.delete({ where: uniqueWhere });
            }

            const record = await transaction.idempotencyKey.create({
                data: {
                    userId: ownerId,
                    key,
                    requestHash,
                    status: 'PROCESSING',
                    responseStatus: typeof responseStatus === 'function' ? 200 : responseStatus,
                    responseBody: {},
                    expiresAt: new Date(Date.now() + KEY_TTL_MS),
                },
                select: { id: true },
            });
            const result = await execute(transaction);
            const responseBody = toResponse(result);
            await transaction.idempotencyKey.update({
                where: { id: record.id },
                data: {
                    status: 'COMPLETED',
                    responseStatus: typeof responseStatus === 'function'
                        ? responseStatus(result)
                        : responseStatus,
                    responseBody,
                },
            });
            return result;
        }, { isolationLevel: 'Serializable' });
    } catch (error) {
        if (!['P2002', 'P2034'].includes(error?.code)) throw error;

        const existing = await prisma.idempotencyKey.findUnique({
            where: uniqueWhere,
        });
        if (!existing || existing.expiresAt <= new Date()) {
            if (error.code === 'P2034') {
                throw new HttpError(409, 'A concurrent request conflicted. Retry with the same Idempotency-Key.');
            }
            throw error;
        }
        return readExisting(existing, requestHash, fromResponse);
    }
}

module.exports = executeIdempotently;
