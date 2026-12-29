const invalidateVerifiedPlayersCache = require('./invalidateVerifiedPlayersCache');

class ReviewIdentityDocuments {
    constructor({ userRepository, cacheService }) {
        this.userRepository = userRepository;
        this.cacheService = cacheService;
    }

    async execute(userId, verificationStatus) {
        const result = await this.userRepository.reviewIdentityDocuments(
            userId,
            verificationStatus,
        );
        await invalidateVerifiedPlayersCache(this.cacheService);
        return result;
    }
}

module.exports = ReviewIdentityDocuments;
