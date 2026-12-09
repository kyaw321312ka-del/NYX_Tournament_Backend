class UpdateRegistrationStatus {
    constructor({ registrationRepository }) {
        this.registrationRepository = registrationRepository;
    }

    execute(registrationId, input) {
        return this.registrationRepository.updateStatus(registrationId, input);
    }
}

module.exports = UpdateRegistrationStatus;
