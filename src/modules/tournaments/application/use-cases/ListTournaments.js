class ListTournaments {
    constructor({ tournamentRepository }) {
        this.tournamentRepository = tournamentRepository;
    }

    execute({ page = 1, pageSize = 20, userId = null } = {}) {
        return this.tournamentRepository.list({ page, pageSize, userId });
    }

    executeAdmin({ page = 1, pageSize = 20 } = {}) {
        return this.tournamentRepository.listAll({ page, pageSize });
    }
}

module.exports = ListTournaments;
