const { z } = require('zod');

const listNotificationsSchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    unreadOnly: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
});

const notificationIdSchema = z.object({
    id: z.coerce.number().int().positive(),
});

module.exports = { listNotificationsSchema, notificationIdSchema };
