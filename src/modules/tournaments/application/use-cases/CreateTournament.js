const CreateTournamentDto = require('../dto/CreateTournamentDto');

class CreateTournament {
    constructor({ tournamentRepository, bannerStorage, cacheService }) {
        this.tournamentRepository = tournamentRepository;
        this.bannerStorage = bannerStorage;
        this.cacheService = cacheService;
    }

    async execute(userId, input, bannerFile) {
        let bannerUrl;

        try {
            if (bannerFile) {
                bannerUrl = await this.bannerStorage.save(bannerFile.buffer);
            }

            const result = await this.tournamentRepository.create(
                userId,
                CreateTournamentDto.from({
                    ...input,
                    ...(bannerUrl ? { bannerUrl } : {}),
                }),
            );

            try {
                await this.cacheService.delByPattern('tournaments:list:*');
            } catch (error) {
                console.error('Tournament cache invalidation failed:', error);
            }

            return result;
        } catch (error) {
            if (bannerUrl) {
                try {
                    await this.bannerStorage.remove(bannerUrl);
                } catch (cleanupError) {
                    console.error(
                        'Failed to remove an unreferenced tournament banner:',
                        cleanupError,
                    );
                }
            }

            throw error;
        }
    }
}

module.exports = CreateTournament;
