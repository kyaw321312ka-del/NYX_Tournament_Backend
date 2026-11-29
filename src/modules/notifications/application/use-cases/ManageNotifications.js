class ManageNotifications {
    constructor({ notificationRepository }) {
        this.notificationRepository = notificationRepository;
    }

    list(userId, query) {
        return this.notificationRepository.list(userId, query);
    }

    unreadCount(userId) {
        return this.notificationRepository.unreadCount(userId);
    }

    markAsRead(userId, notificationId) {
        return this.notificationRepository.markAsRead(userId, notificationId);
    }

    markAllAsRead(userId) {
        return this.notificationRepository.markAllAsRead(userId);
    }

    delete(userId, notificationId) {
        return this.notificationRepository.delete(userId, notificationId);
    }
}

module.exports = ManageNotifications;
