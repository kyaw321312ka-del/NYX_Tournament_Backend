const User = require('../../../auth/domain/entities/User');

class GetMyProfile {
    constructor({ userRepository }) {
        this.userRepository = userRepository;
    }

    async execute(userId) {
        const user = await this.userRepository.getAccountProfile(userId);
        return User.fromRecord(user).toAccountProfile();
    }
}

module.exports = GetMyProfile;
