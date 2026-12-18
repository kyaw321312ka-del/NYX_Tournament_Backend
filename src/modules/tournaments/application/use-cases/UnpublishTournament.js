class UnpublishTournament {
    constructor({ tournamentRepository, cacheService }) {
        this.tournamentRepository = tournamentRepository;
        this.cacheService = cacheService;
    }

    async execute(id, userId) {
        const result = await this.tournamentRepository.unpublishOwned(id, userId);

        try {
            await this.cacheService.delByPattern('tournaments:list:*');
        } catch (error) {
            console.error('Tournament cache invalidation failed:', error);
        }

        return result;
    }
}

module.exports = UnpublishTournament;
