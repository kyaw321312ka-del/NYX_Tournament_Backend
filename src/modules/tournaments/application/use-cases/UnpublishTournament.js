class UnpublishTournament {
    constructor({ tournamentRepository }) {
        this.tournamentRepository = tournamentRepository;
    }

    execute(id, userId) {
        return this.tournamentRepository.unpublishOwned(id, userId);
    }
}

module.exports = UnpublishTournament;
