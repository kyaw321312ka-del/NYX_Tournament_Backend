async function approveSeedUser(transaction, userId) {
    await transaction.userIdentityDocuments.upsert({
        where: { userId },
        create: {
            userId,
            verificationStatus: 'approved',
        },
        update: {
            verificationStatus: 'approved',
        },
    });
}

module.exports = approveSeedUser;
