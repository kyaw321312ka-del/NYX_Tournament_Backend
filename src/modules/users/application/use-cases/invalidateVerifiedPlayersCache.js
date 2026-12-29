async function invalidateVerifiedPlayersCache(cacheService) {
    try {
        await cacheService.delByPattern('players:verified:*');
    } catch (error) {
        console.error('Verified player cache invalidation failed:', error);
    }
}

module.exports = invalidateVerifiedPlayersCache;
