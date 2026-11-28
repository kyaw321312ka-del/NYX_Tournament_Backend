class PrismaTokenRevocationRepository {
    constructor(prisma) {
        this.prisma = prisma;
    }

    async revoke(tokenId, expiresAt) {
        const now = new Date();
        await this.prisma.$transaction(async (transaction) => {
            await transaction.revokedAccessToken.deleteMany({
                where: { expiresAt: { lte: now } },
            });
            await transaction.revokedAccessToken.upsert({
                where: { tokenId },
                create: { tokenId, expiresAt },
                update: { expiresAt },
            });
        });
    }

    async isRevoked(tokenId, userId, authVersion) {
        const [revoked, user] = await Promise.all([
            this.prisma.revokedAccessToken.findUnique({
                where: { tokenId },
                select: { tokenId: true },
            }),
            userId === undefined
                ? null
                : this.prisma.user.findUnique({
                    where: { id: userId },
                    select: { authVersion: true },
                }),
        ]);
        return Boolean(revoked)
            || (userId !== undefined && (!user || user.authVersion !== authVersion));
    }
}

module.exports = PrismaTokenRevocationRepository;
