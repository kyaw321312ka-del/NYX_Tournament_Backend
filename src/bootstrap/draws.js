const SingleEliminationGenerator = require('../modules/draws/domain/services/SingleEliminationGenerator');
const ManageTournamentDraws = require('../modules/draws/application/use-cases/ManageTournamentDraws');
const PrismaTournamentDrawRepository = require('../modules/draws/infrastructure/repositories/PrismaTournamentDrawRepository');
const createDrawController = require('../modules/draws/presentation/controllers/DrawController');
const createDrawRouter = require('../modules/draws/presentation/routes/drawRoutes');
const drawSchemas = require('../modules/draws/presentation/validators/drawSchemas');
const createRequireAdmin = require('../shared/middleware/requireAdmin');
const createBlockAdminFromPublic = require('../shared/middleware/blockAdminFromPublic');

function createDrawModule({ prisma, authenticate, notificationService }) {
    const drawRepository = new PrismaTournamentDrawRepository(
        prisma,
        new SingleEliminationGenerator(),
        notificationService,
    );

    return createDrawRouter({
        controller: createDrawController({
            manageTournamentDraws: new ManageTournamentDraws({ drawRepository }),
        }),
        schemas: drawSchemas,
        authenticate,
        requireAdmin: createRequireAdmin(prisma),
        optionalAuthenticate: createBlockAdminFromPublic(prisma, authenticate),
    });
}

module.exports = createDrawModule;
