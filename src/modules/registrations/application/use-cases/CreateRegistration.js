const CreateRegistrationDto = require('../dto/CreateRegistrationDto');

class CreateRegistration {
    constructor({ registrationRepository }) {
        this.registrationRepository = registrationRepository;
    }

    async execute(userId, input, idempotency) {
        return this.registrationRepository.create({
            userId,
            ...CreateRegistrationDto.from(input),
            idempotency,
        });
    }
}

module.exports = CreateRegistration;
