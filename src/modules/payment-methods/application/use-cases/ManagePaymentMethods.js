class ManagePaymentMethods {
    constructor({ paymentMethodRepository, qrStorage }) {
        this.paymentMethodRepository = paymentMethodRepository;
        this.qrStorage = qrStorage;
    }

    async create(input, qrFile) {
        let qrImageUrl;
        try {
            if (qrFile) {
                qrImageUrl = await this.qrStorage.save(qrFile.buffer);
            }
            return await this.paymentMethodRepository.create({
                ...input,
                ...(qrImageUrl ? { qrImageUrl } : {}),
            });
        } catch (error) {
            if (qrImageUrl) await this.removeQrImage(qrImageUrl, 'Failed to remove an unreferenced payment method QR image:');
            throw error;
        }
    }

    listAll() {
        return this.paymentMethodRepository.list();
    }

    listActive() {
        return this.paymentMethodRepository.list({ activeOnly: true });
    }

    get(id) {
        return this.paymentMethodRepository.findById(id);
    }

    async update(id, input, qrFile) {
        let uploadedQrImageUrl;
        try {
            const existing = qrFile ? await this.paymentMethodRepository.findById(id) : null;
            if (qrFile) {
                uploadedQrImageUrl = await this.qrStorage.save(qrFile.buffer);
            }
            const method = await this.paymentMethodRepository.update(id, {
                ...input,
                ...(uploadedQrImageUrl ? { qrImageUrl: uploadedQrImageUrl } : {}),
            });
            if (existing?.qrImageUrl && existing.qrImageUrl !== method.qrImageUrl) {
                await this.removeQrImage(existing.qrImageUrl, 'Failed to remove the previous payment method QR image:');
            }
            return method;
        } catch (error) {
            if (uploadedQrImageUrl) {
                await this.removeQrImage(uploadedQrImageUrl, 'Failed to remove an unreferenced payment method QR image:');
            }
            throw error;
        }
    }

    setStatus(id, isActive) {
        return this.paymentMethodRepository.setStatus(id, isActive);
    }

    async removeQrImage(url, message) {
        try {
            await this.qrStorage.remove(url);
        } catch (error) {
            console.error(message, error);
        }
    }
}

module.exports = ManagePaymentMethods;
