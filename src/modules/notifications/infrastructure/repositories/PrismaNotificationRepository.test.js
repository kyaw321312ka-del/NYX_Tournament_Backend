const test = require('node:test');
const assert = require('node:assert/strict');
const PrismaNotificationRepository = require('./PrismaNotificationRepository');

test('lists only the authenticated user’s notifications with pagination and unread filtering', async () => {
    let listArgs;
    let countArgs;
    const repository = new PrismaNotificationRepository({
        notification: {
            findMany: async (args) => {
                listArgs = args;
                return [{
                    id: 4,
                    userId: 7,
                    title: 'Payment approved',
                    message: 'Your payment was approved.',
                    type: 'PAYMENT',
                    relatedEntityType: 'TOURNAMENT_PAYMENT',
                    relatedEntityId: 12,
                    readAt: null,
                    createdAt: new Date('2026-11-28T10:00:00Z'),
                }];
            },
            count: async (args) => {
                countArgs = args;
                return 1;
            },
        },
    });

    const result = await repository.list(7, { page: 2, pageSize: 10, unreadOnly: true });

    assert.deepEqual(listArgs.where, { userId: 7, readAt: null });
    assert.deepEqual(countArgs.where, { userId: 7, readAt: null });
    assert.equal(listArgs.skip, 10);
    assert.deepEqual(result.pagination, { page: 2, pageSize: 10, total: 1, pageCount: 1 });
    assert.deepEqual(result.items[0].toJSON(), {
        id: 4,
        title: 'Payment approved',
        message: 'Your payment was approved.',
        type: 'PAYMENT',
        relatedEntityType: 'TOURNAMENT_PAYMENT',
        relatedEntityId: 12,
        isRead: false,
        readAt: null,
        createdAt: new Date('2026-11-28T10:00:00Z'),
    });
});

test('marks only the authenticated user’s notification as read', async () => {
    const calls = [];
    const repository = new PrismaNotificationRepository({
        notification: {
            updateMany: async (args) => calls.push(['update', args]),
            findFirst: async (args) => {
                calls.push(['find', args]);
                return {
                    id: 4,
                    userId: 7,
                    title: 'Payment approved',
                    message: 'Your payment was approved.',
                    type: 'PAYMENT',
                    readAt: new Date(),
                };
            },
        },
    });

    const result = await repository.markAsRead(7, 4);

    assert.deepEqual(calls[0][1].where, { id: 4, userId: 7, readAt: null });
    assert.deepEqual(calls[1][1].where, { id: 4, userId: 7 });
    assert.equal(result.toJSON().isRead, true);
});

test('does not disclose notification existence across users', async () => {
    const repository = new PrismaNotificationRepository({
        notification: {
            updateMany: async ({ where }) => {
                assert.deepEqual(where, { id: 4, userId: 7, readAt: null });
                return { count: 0 };
            },
            findFirst: async ({ where }) => {
                assert.deepEqual(where, { id: 4, userId: 7 });
                return null;
            },
        },
    });

    await assert.rejects(repository.markAsRead(7, 4), {
        statusCode: 404,
        message: 'Notification not found.',
    });
});

test('counts and marks all unread notifications for only the authenticated user', async () => {
    const calls = [];
    const repository = new PrismaNotificationRepository({
        notification: {
            count: async (args) => {
                calls.push(['count', args]);
                return 3;
            },
            updateMany: async (args) => {
                calls.push(['update', args]);
                return { count: 3 };
            },
        },
    });

    assert.equal(await repository.unreadCount(7), 3);
    assert.deepEqual(await repository.markAllAsRead(7), { updatedCount: 3 });
    assert.deepEqual(calls[0][1].where, { userId: 7, readAt: null });
    assert.deepEqual(calls[1][1].where, { userId: 7, readAt: null });
});

test('deletes only the authenticated user’s notification', async () => {
    let deleteArgs;
    const repository = new PrismaNotificationRepository({
        notification: {
            deleteMany: async (args) => {
                deleteArgs = args;
                return { count: 1 };
            },
        },
    });

    await repository.delete(7, 4);
    assert.deepEqual(deleteArgs.where, { id: 4, userId: 7 });
});
