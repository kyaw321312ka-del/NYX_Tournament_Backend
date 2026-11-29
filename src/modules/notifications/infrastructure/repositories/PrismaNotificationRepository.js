const HttpError = require('../../../../shared/errors/HttpError');
const Notification = require('../../domain/entities/Notification');

class PrismaNotificationRepository {
    constructor(prisma) {
        this.prisma = prisma;
    }

    create(transaction, data) {
        return transaction.notification.create({ data });
    }

    async list(userId, { page, pageSize, unreadOnly }) {
        const where = {
            userId: Number(userId),
            ...(unreadOnly ? { readAt: null } : {}),
        };
        const [records, total] = await Promise.all([
            this.prisma.notification.findMany({
                where,
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                skip: (page - 1) * pageSize,
                take: pageSize,
            }),
            this.prisma.notification.count({ where }),
        ]);
        return {
            items: records.map(Notification.fromRecord),
            pagination: {
                page,
                pageSize,
                total,
                pageCount: total === 0 ? 0 : Math.ceil(total / pageSize),
            },
        };
    }

    async unreadCount(userId) {
        return this.prisma.notification.count({
            where: { userId: Number(userId), readAt: null },
        });
    }

    async markAsRead(userId, notificationId) {
        const id = Number(notificationId);
        await this.prisma.notification.updateMany({
            where: { id, userId: Number(userId), readAt: null },
            data: { readAt: new Date() },
        });
        const record = await this.prisma.notification.findFirst({
            where: { id, userId: Number(userId) },
        });
        if (!record) {
            throw new HttpError(404, 'Notification not found.');
        }
        return Notification.fromRecord(record);
    }

    async markAllAsRead(userId) {
        const result = await this.prisma.notification.updateMany({
            where: { userId: Number(userId), readAt: null },
            data: { readAt: new Date() },
        });
        return { updatedCount: result.count };
    }

    async delete(userId, notificationId) {
        const result = await this.prisma.notification.deleteMany({
            where: { id: Number(notificationId), userId: Number(userId) },
        });
        if (result.count !== 1) {
            throw new HttpError(404, 'Notification not found.');
        }
    }
}

module.exports = PrismaNotificationRepository;
