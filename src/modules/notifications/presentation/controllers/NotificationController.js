function createNotificationController({ manageNotifications }) {
    return {
        async list(req, res, next) {
            try {
                const result = await manageNotifications.list(req.auth.userId, req.validatedQuery);
                return res.status(200).json({
                    success: true,
                    data: result.items.map((item) => item.toJSON()),
                    pagination: result.pagination,
                });
            } catch (error) {
                return next(error);
            }
        },

        async unreadCount(req, res, next) {
            try {
                const count = await manageNotifications.unreadCount(req.auth.userId);
                return res.status(200).json({ success: true, data: { unreadCount: count } });
            } catch (error) {
                return next(error);
            }
        },

        async markAsRead(req, res, next) {
            try {
                const notification = await manageNotifications.markAsRead(
                    req.auth.userId,
                    req.validatedParams.id,
                );
                return res.status(200).json({ success: true, data: notification.toJSON() });
            } catch (error) {
                return next(error);
            }
        },

        async markAllAsRead(req, res, next) {
            try {
                const result = await manageNotifications.markAllAsRead(req.auth.userId);
                return res.status(200).json({ success: true, data: result });
            } catch (error) {
                return next(error);
            }
        },

        async remove(req, res, next) {
            try {
                await manageNotifications.delete(req.auth.userId, req.validatedParams.id);
                return res.status(204).end();
            } catch (error) {
                return next(error);
            }
        },
    };
}

module.exports = createNotificationController;
