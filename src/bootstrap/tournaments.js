const PrismaTournamentRepository = require('../modules/tournaments/infrastructure/repositories/PrismaTournamentRepository');
const CreateTournament = require('../modules/tournaments/application/use-cases/CreateTournament');
const GetTournament = require('../modules/tournaments/application/use-cases/GetTournament');
const ListTournaments = require('../modules/tournaments/application/use-cases/ListTournaments');
const UpdateTournament = require('../modules/tournaments/application/use-cases/UpdateTournament');
const PublishTournament = require('../modules/tournaments/application/use-cases/PublishTournament');
const UnpublishTournament = require('../modules/tournaments/application/use-cases/UnpublishTournament');
const DeleteTournament = require('../modules/tournaments/application/use-cases/DeleteTournament');
const LocalTournamentBannerStorage = require('../modules/tournaments/infrastructure/services/LocalTournamentBannerStorage');
const createTournamentController = require('../modules/tournaments/presentation/controllers/TournamentController');
const createTournamentRouter = require('../modules/tournaments/presentation/routes/tournamentRoutes');
const createAdminTournamentRouter = require('../modules/tournaments/presentation/routes/adminTournamentRoutes');
const tournamentSchemas = require('../modules/tournaments/presentation/validators/tournamentSchemas');
const createRequireAdmin = require('../shared/middleware/requireAdmin');
const createBlockAdminFromPublic = require('../shared/middleware/blockAdminFromPublic');
const cacheService = require('../shared/cache/CacheService');

function createTournamentModule({ prisma, authenticate, notificationService }) {
    const tournamentRepository = new PrismaTournamentRepository(prisma, notificationService);
    const bannerStorage = new LocalTournamentBannerStorage();
    const controller = createTournamentController({
        createTournament: new CreateTournament({
            tournamentRepository,
            bannerStorage,
            cacheService,
        }),
        getTournament: new GetTournament({ tournamentRepository }),
        listTournaments: new ListTournaments({
            tournamentRepository,
            cacheService,
        }),
        updateTournament: new UpdateTournament({
            tournamentRepository,
            bannerStorage,
            cacheService,
        }),
        publishTournament: new PublishTournament({
            tournamentRepository,
            cacheService,
        }),
        unpublishTournament: new UnpublishTournament({
            tournamentRepository,
            cacheService,
        }),
        deleteTournament: new DeleteTournament({
            tournamentRepository,
            cacheService,
        }),
    });

    const requireAdmin = createRequireAdmin(prisma);

    return {
        routes: createTournamentRouter({
            controller,
            schemas: tournamentSchemas,
            authenticate,
            requireAdmin,
            optionalAuthenticate: createBlockAdminFromPublic(prisma, authenticate),
        }),
        adminRoutes: createAdminTournamentRouter({
            controller,
            schemas: tournamentSchemas,
            authenticate,
            requireAdmin,
        }),
    };
}

module.exports = createTournamentModule;
