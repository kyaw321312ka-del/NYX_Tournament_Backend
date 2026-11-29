class NotificationService {
    constructor({ notificationRepository }) {
        this.notificationRepository = notificationRepository;
    }

    create(transaction, notification) {
        return this.notificationRepository.create(transaction, notification);
    }
}

module.exports = NotificationService;
