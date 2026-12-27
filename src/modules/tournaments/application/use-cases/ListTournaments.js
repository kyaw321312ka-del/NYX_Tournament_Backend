const Tournament = require('../../domain/entities/Tournament');

class ListTournaments {
    constructor({ tournamentRepository, cacheService }) {
        this.tournamentRepository = tournamentRepository;
        this.cacheService = cacheService;
    }

    async execute({ page = 1, pageSize = 20, userId = null } = {}) {
        const cacheKey = [
            'tournaments',
            'list',
            'public',
            `user:${userId ?? 'anonymous'}`,
            `page:${page}`,
            `size:${pageSize}`,
        ].join(':');

        let cachedResult = null;
        try {
            cachedResult = await this.cacheService.get(cacheKey);
        } catch (error) {
            console.error('Tournament list cache read failed:', error);
        }

        if (cachedResult !== null) {
            return {
                items: cachedResult.items.map((item) => Tournament.fromRecord(item)),
                pagination: cachedResult.pagination,
                cacheStatus: 'HIT',
            };
        }

        const result = await this.tournamentRepository.list({
            page,
            pageSize,
            userId,
        });

        const cacheData = {
            items: result.items.map((item) => item.toJSON()),
            pagination: result.pagination,
        };

        try {
            await this.cacheService.set(cacheKey, cacheData, 300);
        } catch (error) {
            console.error('Tournament list cache write failed:', error);
        }

        return {
            ...result,
            cacheStatus: 'MISS',
        };
    }

    executeAdmin({ page = 1, pageSize = 20 }) {
        return this.tournamentRepository.listAll({ page, pageSize });
    }
}

module.exports = ListTournaments;
