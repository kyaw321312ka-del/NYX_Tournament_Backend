async function submitWithProof(proofStorage, file, submitPayment) {
    const proofFilename = await proofStorage.save(file.buffer);
    try {
        const payment = await submitPayment(proofFilename);
        if (payment.proofImageUrl !== proofFilename) {
            try {
                await proofStorage.remove(proofFilename);
            } catch (cleanupError) {
                console.error('Failed to remove a replayed payment screenshot:', cleanupError);
            }
        }
        return payment;
    } catch (error) {
        try {
            await proofStorage.remove(proofFilename);
        } catch (cleanupError) {
            console.error('Failed to remove an unreferenced payment screenshot:', cleanupError);
        }
        throw error;
    }
}

class TournamentPayments {
    constructor({ paymentRepository, proofStorage }) {
        this.paymentRepository = paymentRepository;
        this.proofStorage = proofStorage;
    }

    async submit(userId, registrationId, input, file, idempotency) {
        return submitWithProof(this.proofStorage, file, (proofImageUrl) =>
            this.paymentRepository.submit({
                userId,
                registrationId,
                paymentMethodId: input.paymentMethodId,
                proofImageUrl,
                transactionReference: input.transactionReference,
                idempotency,
            }),
        );
    }

    async submitForNewSinglesRegistration(userId, tournamentCategoryId, input, file, idempotency) {
        return submitWithProof(this.proofStorage, file, (proofImageUrl) =>
            this.paymentRepository.submitForNewSinglesRegistration({
                userId,
                tournamentCategoryId,
                paymentMethodId: input.paymentMethodId,
                proofImageUrl,
                transactionReference: input.transactionReference,
                idempotency,
            }),
        );
    }

    list(query) {
        return this.paymentRepository.list(query);
    }

    listMine(userId, query) {
        return this.paymentRepository.listMine(userId, query);
    }

    listPending(query) {
        return this.paymentRepository.listPending(query);
    }

    listAdmin(query) {
        return this.paymentRepository.listAdmin(query);
    }

    review(adminId, paymentId, decision, rejectionReason, idempotency) {
        return this.paymentRepository.review({
            adminId,
            paymentId,
            decision,
            rejectionReason,
            idempotency,
        });
    }

    async readProof(paymentId) {
        const filename = await this.paymentRepository.findProofFilename(paymentId);
        return this.proofStorage.read(filename);
    }

    async readMyProof(userId, paymentId) {
        const filename = await this.paymentRepository.findMyProofFilename(
            userId,
            paymentId,
        );
        return this.proofStorage.read(filename);
    }
}

module.exports = TournamentPayments;
