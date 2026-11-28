class AuthRepository {
    async findUserByEmail() {
        throw new Error('AuthRepository.findUserByEmail must be implemented');
    }

    async findPendingEmailChangeByEmail() {
        throw new Error('AuthRepository.findPendingEmailChangeByEmail must be implemented');
    }

    async findUserById() {
        throw new Error('AuthRepository.findUserById must be implemented');
    }

    async listPlayerCategories() {
        throw new Error('AuthRepository.listPlayerCategories must be implemented');
    }

    async findCategoriesByIds() {
        throw new Error('AuthRepository.findCategoriesByIds must be implemented');
    }

    async findPendingRegistration() {
        throw new Error('AuthRepository.findPendingRegistration must be implemented');
    }

    async savePendingRegistration() {
        throw new Error('AuthRepository.savePendingRegistration must be implemented');
    }

    async incrementPendingAttempts() {
        throw new Error('AuthRepository.incrementPendingAttempts must be implemented');
    }

    async deletePendingRegistration() {
        throw new Error('AuthRepository.deletePendingRegistration must be implemented');
    }

    async completePendingRegistration() {
        throw new Error('AuthRepository.completePendingRegistration must be implemented');
    }

    async savePasswordResetRequest() {
        throw new Error('AuthRepository.savePasswordResetRequest must be implemented');
    }

    async findPasswordResetRequest() {
        throw new Error('AuthRepository.findPasswordResetRequest must be implemented');
    }

    async incrementPasswordResetAttempts() {
        throw new Error('AuthRepository.incrementPasswordResetAttempts must be implemented');
    }

    async verifyPasswordResetOtp() {
        throw new Error('AuthRepository.verifyPasswordResetOtp must be implemented');
    }

    async completePasswordReset() {
        throw new Error('AuthRepository.completePasswordReset must be implemented');
    }
}

module.exports = AuthRepository;
