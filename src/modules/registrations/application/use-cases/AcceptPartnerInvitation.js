class AcceptPartnerInvitation {
    constructor({ registrationRepository }) {
        this.registrationRepository = registrationRepository;
    }

    async execute(userId, invitationId, idempotency) {
        return this.registrationRepository.acceptPartnerInvitation(userId, invitationId, idempotency);
    }
}

module.exports = AcceptPartnerInvitation;
