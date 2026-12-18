const UpdateTournamentDto = require('../dto/UpdateTournamentDto');

class UpdateTournament {
    constructor({ tournamentRepository, bannerStorage, cacheService }) {
        this.tournamentRepository = tournamentRepository;
        this.bannerStorage = bannerStorage;
        this.cacheService = cacheService;
    }

    async execute(id, userId, input, bannerFile) {
        let uploadedBannerUrl;

        try {
            if (bannerFile) {
                uploadedBannerUrl = await this.bannerStorage.save(bannerFile.buffer);
            }

            const result = await this.tournamentRepository.updateOwned(
                id,
                userId,
                UpdateTournamentDto.from({
                    ...input,
                    ...(uploadedBannerUrl ? { bannerUrl: uploadedBannerUrl } : {}),
                }),
            );

            try {
                await this.cacheService.delByPattern('tournaments:list:*');
            } catch (error) {
                console.error('Tournament cache invalidation failed:', error);
            }

            if (
                result.previousBannerUrl &&
                result.previousBannerUrl !== result.tournament.bannerUrl
            ) {
                try {
                    await this.bannerStorage.remove(result.previousBannerUrl);
                } catch (error) {
                    console.error(
                        'Failed to remove the previous tournament banner:',
                        error,
                    );
                }
            }

            return result.tournament;
        } catch (error) {
            // Only remove a newly uploaded banner if the database update failed.
            if (uploadedBannerUrl) {
                try {
                    await this.bannerStorage.remove(uploadedBannerUrl);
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

module.exports = UpdateTournament;
