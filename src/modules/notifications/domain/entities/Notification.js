class Notification {
    constructor(record) {
        Object.assign(this, record);
    }

    static fromRecord(record) {
        return record ? new Notification(record) : null;
    }

    toJSON() {
        return {
            id: this.id,
            title: this.title,
            message: this.message,
            type: this.type,
            relatedEntityType: this.relatedEntityType,
            relatedEntityId: this.relatedEntityId,
            isRead: Boolean(this.readAt),
            readAt: this.readAt,
            createdAt: this.createdAt,
        };
    }
}

module.exports = Notification;
