const ManageNotifications = require('../modules/notifications/application/use-cases/ManageNotifications');
const NotificationService = require('../modules/notifications/application/services/NotificationService');
const PrismaNotificationRepository = require('../modules/notifications/infrastructure/repositories/PrismaNotificationRepository');
const createNotificationController = require('../modules/notifications/presentation/controllers/NotificationController');
const createNotificationRouter = require('../modules/notifications/presentation/routes/notificationRoutes');
const notificationSchemas = require('../modules/notifications/presentation/validators/notificationSchemas');

function createNotificationModule({ prisma, authenticate }) {
    const notificationRepository = new PrismaNotificationRepository(prisma);
    const notificationService = new NotificationService({ notificationRepository });
    const controller = createNotificationController({
        manageNotifications: new ManageNotifications({ notificationRepository }),
    });

    return {
        routes: createNotificationRouter({
            controller,
            schemas: notificationSchemas,
            authenticate,
        }),
        notificationService,
    };
}

module.exports = createNotificationModule;
