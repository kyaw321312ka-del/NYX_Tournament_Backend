const express = require('express');
const validate = require('../../../../shared/middleware/validateRequest');

function createNotificationRouter({ controller, schemas, authenticate }) {
    const router = express.Router();

    router.get(
        '/',
        authenticate,
        validate(schemas.listNotificationsSchema, 'query'),
        controller.list,
    );
    router.get('/unread-count', authenticate, controller.unreadCount);
    router.patch('/read-all', authenticate, controller.markAllAsRead);
    router.patch(
        '/:id/read',
        authenticate,
        validate(schemas.notificationIdSchema, 'params'),
        controller.markAsRead,
    );
    router.delete(
        '/:id',
        authenticate,
        validate(schemas.notificationIdSchema, 'params'),
        controller.remove,
    );

    return router;
}

module.exports = createNotificationRouter;
