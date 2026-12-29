class ListPublicPlayers {
    constructor({ userRepository, cacheService }) {
        this.userRepository = userRepository;
        this.cacheService = cacheService;
    }

    async execute({ page = 1, pageSize = 20 } = {}) {
        const cacheKey = `players:verified:page:${page}:size:${pageSize}`;
        let cachedResult = null;

        try {
            cachedResult = await this.cacheService.get(cacheKey);
        } catch (error) {
            console.error('Verified player cache read failed:', error);
        }

        if (cachedResult !== null) {
            return {
                ...cachedResult,
                cacheStatus: 'HIT',
            };
        }

        const result = await this.userRepository.listPublicPlayers({
            page,
            pageSize,
        });

        try {
            await this.cacheService.set(cacheKey, result, 300);
        } catch (error) {
            console.error('Verified player cache write failed:', error);
        }

        return {
            ...result,
            cacheStatus: 'MISS',
        };
    }
}

module.exports = ListPublicPlayers;
