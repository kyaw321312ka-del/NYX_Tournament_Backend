class DeleteTournament {
    constructor({ tournamentRepository, cacheService }) {
        this.tournamentRepository = tournamentRepository;
        this.cacheService = cacheService;
    }

    async execute(id, userId) {
        const result = await this.tournamentRepository.deleteOwned(id, userId);

        try {
            await this.cacheService.delByPattern('tournaments:list:*');
        } catch (error) {
            console.error('Tournament cache invalidation failed:', error);
        }

        return result;
    }
}

module.exports = DeleteTournament;
