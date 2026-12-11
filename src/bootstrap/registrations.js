const PrismaRegistrationRepository = require('../modules/registrations/infrastructure/repositories/PrismaRegistrationRepository');
const CreateRegistration = require('../modules/registrations/application/use-cases/CreateRegistration');
const ListMyRegistrations = require('../modules/registrations/application/use-cases/ListMyRegistrations');
const ListAdminRegistrations = require('../modules/registrations/application/use-cases/ListAdminRegistrations');
const ListRegistrationStatuses = require('../modules/registrations/application/use-cases/ListRegistrationStatuses');
const CreatePartnerInvitation = require('../modules/registrations/application/use-cases/CreatePartnerInvitation');
const ListReceivedInvitations = require('../modules/registrations/application/use-cases/ListReceivedInvitations');
const ListSentInvitations = require('../modules/registrations/application/use-cases/ListSentInvitations');
const ListCategoryPartnerInvitations = require('../modules/registrations/application/use-cases/ListCategoryPartnerInvitations');
const AcceptPartnerInvitation = require('../modules/registrations/application/use-cases/AcceptPartnerInvitation');
const DeclinePartnerInvitation = require('../modules/registrations/application/use-cases/DeclinePartnerInvitation');
const CancelPartnerInvitation = require('../modules/registrations/application/use-cases/CancelPartnerInvitation');
const CancelRegistrationForPartnerChange = require('../modules/registrations/application/use-cases/CancelRegistrationForPartnerChange');
const UpdateRegistrationStatus = require('../modules/registrations/application/use-cases/UpdateRegistrationStatus');
const createRegistrationController = require('../modules/registrations/presentation/controllers/RegistrationController');
const createRegistrationRouter = require('../modules/registrations/presentation/routes/registrationRoutes');
const createAdminRegistrationRouter = require('../modules/registrations/presentation/routes/adminRegistrationRoutes');
const registrationSchemas = require('../modules/registrations/presentation/validators/registrationSchemas');
const createRequirePlayer = require('../shared/middleware/requirePlayer');
const createRequireAdmin = require('../shared/middleware/requireAdmin');
const createBlockAdminFromPublic = require('../shared/middleware/blockAdminFromPublic');

function createRegistrationModule({ prisma, authenticate, notificationService }) {
    const registrationRepository = new PrismaRegistrationRepository(prisma, notificationService);
    const controller = createRegistrationController({
        createRegistration: new CreateRegistration({ registrationRepository }),
        listMyRegistrations: new ListMyRegistrations({ registrationRepository }),
        listAdminRegistrations: new ListAdminRegistrations({ registrationRepository }),
        listRegistrationStatuses: new ListRegistrationStatuses({ registrationRepository }),
        createPartnerInvitation: new CreatePartnerInvitation({ registrationRepository }),
        listReceivedInvitations: new ListReceivedInvitations({ registrationRepository }),
        listSentInvitations: new ListSentInvitations({ registrationRepository }),
        listCategoryPartnerInvitations: new ListCategoryPartnerInvitations({ registrationRepository }),
        acceptPartnerInvitation: new AcceptPartnerInvitation({ registrationRepository }),
        declinePartnerInvitation: new DeclinePartnerInvitation({ registrationRepository }),
        cancelPartnerInvitation: new CancelPartnerInvitation({ registrationRepository }),
        cancelRegistrationForPartnerChange: new CancelRegistrationForPartnerChange({ registrationRepository }),
        updateRegistrationStatus: new UpdateRegistrationStatus({ registrationRepository }),
    });

    const requireAdmin = createRequireAdmin(prisma);

    return {
        routes: createRegistrationRouter({
            controller,
            schemas: registrationSchemas,
            authenticate,
            requirePlayer: createRequirePlayer(prisma),
            optionalAuthenticate: createBlockAdminFromPublic(prisma, authenticate),
        }),
        adminRoutes: createAdminRegistrationRouter({
            controller,
            schemas: registrationSchemas,
            authenticate,
            requireAdmin,
        }),
    };
}

module.exports = createRegistrationModule;
