class CancelRegistrationForPartnerChange {
    constructor({ registrationRepository }) {
        this.registrationRepository = registrationRepository;
    }

    execute(userId, registrationId) {
        return this.registrationRepository.cancelRejectedDoublesRegistration(
            userId,
            registrationId,
        );
    }
}

module.exports = CancelRegistrationForPartnerChange;
