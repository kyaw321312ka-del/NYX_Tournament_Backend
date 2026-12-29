const PrismaUserRepository = require('../modules/users/infrastructure/repositories/PrismaUserRepository');
const LocalPlayerProfileImageStorage = require('../modules/users/infrastructure/services/LocalPlayerProfileImageStorage');
const LocalIdentityDocumentStorage = require('../modules/users/infrastructure/services/LocalIdentityDocumentStorage');
const UpdatePlayerProfileImage = require('../modules/users/application/use-cases/UpdatePlayerProfileImage');
const UpdateIdentityDocuments = require('../modules/users/application/use-cases/UpdateIdentityDocuments');
const UpdateUserProfile = require('../modules/users/application/use-cases/UpdateUserProfile');
const VerifyEmailChange = require('../modules/users/application/use-cases/VerifyEmailChange');
const ReviewIdentityDocuments = require('../modules/users/application/use-cases/ReviewIdentityDocuments');
const ListAdminPlayers = require('../modules/users/application/use-cases/ListAdminPlayers');
const ListPublicPlayers = require('../modules/users/application/use-cases/ListPublicPlayers');
const GetAdminPlayerDetails = require('../modules/users/application/use-cases/GetAdminPlayerDetails');
const GetAdminIdentityDocument = require('../modules/users/application/use-cases/GetAdminIdentityDocument');
const GetMyProfile = require('../modules/users/application/use-cases/GetMyProfile');
const cacheService = require('../shared/cache/CacheService');
const OtpService = require('../modules/auth/domain/services/OtpService');
const EmailOtpSender = require('../modules/auth/infrastructure/services/EmailOtpSender');
const PasswordHasher = require('../modules/auth/infrastructure/services/PasswordHasher');
const createUserRouter = require('../modules/users/presentation/routes/userRoutes');
const createAdminUserRouter = require('../modules/users/presentation/routes/adminUserRoutes');
const createRequireAdmin = require('../shared/middleware/requireAdmin');

function createUserModule({ prisma, authenticate }) {
    const userRepository = new PrismaUserRepository(prisma);
    const profileImageStorage = new LocalPlayerProfileImageStorage();
    const identityDocumentStorage = new LocalIdentityDocumentStorage();
    const updatePlayerProfileImage = new UpdatePlayerProfileImage({
        userRepository,
        imageStorage: profileImageStorage,
        cacheService,
    });
    const updateIdentityDocuments = new UpdateIdentityDocuments({
        userRepository,
        documentStorage: identityDocumentStorage,
        cacheService,
    });
    const updateUserProfile = new UpdateUserProfile({
        userRepository,
        passwordHasher: new PasswordHasher(),
        otpService: new OtpService(),
        emailOtpSender: new EmailOtpSender(),
        profileImageStorage,
        identityDocumentStorage,
        cacheService,
    });
    const verifyEmailChange = new VerifyEmailChange({
        userRepository,
        otpService: new OtpService(),
    });
    const reviewIdentityDocuments = new ReviewIdentityDocuments({
        userRepository,
        cacheService,
    });
    const listAdminPlayers = new ListAdminPlayers({ userRepository });
    const listPublicPlayers = new ListPublicPlayers({
        userRepository,
        cacheService,
    });
    const publicPlayerRoutes = require('../modules/users/presentation/routes/publicPlayerRoutes')({
        listPublicPlayers,
    });
    const getAdminPlayerDetails = new GetAdminPlayerDetails({ userRepository });
    const getAdminIdentityDocument = new GetAdminIdentityDocument({
        userRepository,
        documentStorage: identityDocumentStorage,
    });
    const getMyProfile = new GetMyProfile({ userRepository });

    const requireAdmin = createRequireAdmin(prisma);
    return {
        userRoutes: createUserRouter({
            authenticate,
            getMyProfile,
            updatePlayerProfileImage,
            updateIdentityDocuments,
            updateUserProfile,
            verifyEmailChange,
            reviewIdentityDocuments,
            listPublicPlayers,
            requireAdmin,
        }),
        publicPlayerRoutes,
        adminUserRoutes: createAdminUserRouter({
            authenticate,
            requireAdmin,
            listAdminPlayers,
            getAdminPlayerDetails,
            getAdminIdentityDocument,
        }),
    };
}

module.exports = createUserModule;
