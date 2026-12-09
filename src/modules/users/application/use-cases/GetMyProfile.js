const User = require('../../../auth/domain/entities/User');

class GetMyProfile {
    constructor({ userRepository }) {
        this.userRepository = userRepository;
    }

    async execute(userId) {
        const user = await this.userRepository.getAccountProfile(userId);
        return {
            ...User.fromRecord(user).toAccountProfile(),
            points: user.points ?? 0,
            rankingPosition: user.rankingPosition ?? null,
        };
    }
}

module.exports = GetMyProfile;
