const TournamentPayment = require('../../domain/entities/TournamentPayment');
const PaymentError = require('../../domain/errors/PaymentError');
const executeIdempotently = require('../../../../shared/idempotency/executeIdempotently');
const RegistrationEligibilityService = require('../../../registrations/domain/services/RegistrationEligibilityService');
const PairingType = require('../../../tournaments/domain/enums/PairingType');

const paymentInclude = {
    registration: {
        include: {
            status: { select: { name: true } },
            category: {
                include: {
                    eventCategory: true,
                    ageGroup: true,
                    tournament: { select: { id: true, title: true } },
                },
            },
            creator: {
                select: {
                    id: true,
                    name: true,
                    email: true,
                    profile: { select: { clubName: true } },
                },
            },
            members: {
                include: {
                    user: {
                        select: {
                            id: true,
                            name: true,
                            email: true,
                            profile: { select: { clubName: true } },
                        },
                    },
                },
            },
        },
    },
};
const eligibilityService = new RegistrationEligibilityService();

async function createSubmittedPayment(transaction, {
    ownerId,
    registrationId,
    paymentMethodId,
    proofImageUrl,
    transactionReference,
}) {
    const rows = await transaction.$queryRaw`
        SELECT id FROM tournament_registrations WHERE id = ${registrationId} FOR UPDATE
    `;
    if (!rows.length) {
        throw new PaymentError(404, 'Registration not found.');
    }

    const registration = await transaction.tournamentRegistration.findUnique({
        where: { id: registrationId },
        include: {
            status: { select: { name: true } },
            category: { select: { entryFee: true } },
        },
    });
    if (registration.registeredBy !== ownerId) {
        throw new PaymentError(403, 'Only the registration creator can submit its payment.');
    }
    if (registration.status.name !== 'pending') {
        throw new PaymentError(409, 'Payment can only be submitted for a pending registration.');
    }

    const methodRows = await transaction.$queryRaw`
        SELECT id FROM payment_methods WHERE id = ${paymentMethodId} FOR UPDATE
    `;
    if (!methodRows.length) {
        throw new PaymentError(404, 'Payment method not found.');
    }
    const paymentMethod = await transaction.paymentMethod.findUnique({
        where: { id: paymentMethodId },
    });
    if (!paymentMethod.isActive) {
        throw new PaymentError(409, 'This payment method is inactive.');
    }

    const existing = await transaction.tournamentPayment.findFirst({
        where: {
            registrationId,
            status: { in: ['submitted', 'paid'] },
        },
        select: { id: true, status: true },
    });
    if (existing) {
        throw new PaymentError(
            409,
            existing.status === 'paid'
                ? 'This registration already has a paid payment.'
                : 'A payment screenshot is already awaiting verification.',
        );
    }

    return transaction.tournamentPayment.create({
        data: {
            registrationId,
            paymentMethodId,
            paymentMethodName: paymentMethod.paymentMethodName,
            accountName: paymentMethod.accountName,
            accountNumber: paymentMethod.accountNumber,
            amount: registration.category.entryFee,
            currency: 'MMK',
            proofImageUrl,
            transactionReference,
            status: 'submitted',
        },
        include: paymentInclude,
    });
}

class PrismaTournamentPaymentRepository {
    constructor(prisma, notificationService) {
        this.prisma = prisma;
        this.notificationService = notificationService;
    }

    async submit({
        userId,
        registrationId,
        paymentMethodId,
        proofImageUrl,
        transactionReference,
        idempotency,
    }) {
        const id = Number(registrationId);
        const ownerId = Number(userId);
        const methodId = Number(paymentMethodId);
        const submitPayment = (transaction) => createSubmittedPayment(transaction, {
            ownerId,
            registrationId: id,
            paymentMethodId: methodId,
            proofImageUrl,
            transactionReference,
        });
        const payment = idempotency
            ? await executeIdempotently(this.prisma, {
                userId: ownerId,
                ...idempotency,
                responseStatus: 201,
                execute: submitPayment,
                toResponse: (record) => TournamentPayment.fromRecord(record).toJSON(),
                fromResponse: TournamentPayment.fromJSON,
            })
            : await this.prisma.$transaction(submitPayment, { isolationLevel: 'Serializable' });

        return payment instanceof TournamentPayment ? payment : TournamentPayment.fromRecord(payment);
    }

    async submitForNewSinglesRegistration({
        userId,
        tournamentCategoryId,
        paymentMethodId,
        proofImageUrl,
        transactionReference,
        idempotency,
    }) {
        const ownerId = Number(userId);
        const categoryId = Number(tournamentCategoryId);
        const methodId = Number(paymentMethodId);
        const createRegistrationAndPayment = async (transaction) => {
            await transaction.$queryRaw`
                SELECT id FROM tournament_categories WHERE id = ${categoryId} FOR UPDATE
            `;
            const category = await transaction.tournamentCategory.findUnique({
                where: { id: categoryId },
                include: {
                    eventCategory: true,
                    ageGroup: true,
                    tournament: {
                        select: { id: true, title: true, createdBy: true, publicationStatus: true },
                    },
                },
            });
            if (!category) {
                throw new PaymentError(404, 'Tournament category not found.');
            }

            const categoryRule = eligibilityService.validateCategory(category);
            if (categoryRule.pairingType !== PairingType.SINGLES) {
                throw new PaymentError(
                    400,
                    'Doubles registrations require an accepted partner invitation before payment.',
                );
            }

            const player = await transaction.user.findUnique({
                where: { id: ownerId },
                select: {
                    id: true,
                    name: true,
                    emailVerifiedAt: true,
                    profile: { select: { gender: true, birthday: true } },
                    identityDocuments: { select: { verificationStatus: true } },
                },
            });
            eligibilityService.validatePlayers(category, [player]);

            const existingRegistration = await transaction.tournamentRegistration.findFirst({
                where: {
                    tournamentCategoryId: categoryId,
                    status: { is: { name: { in: ['pending', 'confirmed'] } } },
                    members: { some: { userId: ownerId } },
                },
                select: { id: true },
            });
            if (existingRegistration) {
                throw new PaymentError(
                    409,
                    'An active registration already exists. Submit payment for that registration instead.',
                );
            }

            const status = await transaction.tournamentRegistrationStatus.upsert({
                where: { name: 'pending' },
                update: {},
                create: { name: 'pending' },
            });
            const registration = await transaction.tournamentRegistration.create({
                data: {
                    tournamentCategoryId: categoryId,
                    registeredBy: ownerId,
                    statusId: status.id,
                    members: { create: [{ userId: ownerId }] },
                },
                select: { id: true },
            });
            await this.notificationService.create(transaction, {
                userId: category.tournament.createdBy,
                title: 'New tournament registration',
                message: `${player.name} registered for ${category.tournament.title} - ${category.eventCategory.name}.`,
                type: 'REGISTRATION',
                relatedEntityType: 'TOURNAMENT_REGISTRATION',
                relatedEntityId: registration.id,
            });

            return createSubmittedPayment(transaction, {
                ownerId,
                registrationId: registration.id,
                paymentMethodId: methodId,
                proofImageUrl,
                transactionReference,
            });
        };
        const payment = idempotency
            ? await executeIdempotently(this.prisma, {
                userId: ownerId,
                ...idempotency,
                responseStatus: 201,
                execute: createRegistrationAndPayment,
                toResponse: (record) => TournamentPayment.fromRecord(record).toJSON(),
                fromResponse: TournamentPayment.fromJSON,
            })
            : await this.prisma.$transaction(
                createRegistrationAndPayment,
                { isolationLevel: 'Serializable' },
            );

        return payment instanceof TournamentPayment ? payment : TournamentPayment.fromRecord(payment);
    }

    async list({ status, page, pageSize, includeStatusCounts = false }) {
        const where = status === 'all' ? {} : { status };
        const paymentStatuses = ['submitted', 'paid', 'rejected'];
        const statusCountQueries = includeStatusCounts
            ? [
                this.prisma.tournamentPayment.count({ where: {} }),
                ...paymentStatuses.map((paymentStatus) => (
                    this.prisma.tournamentPayment.count({ where: { status: paymentStatus } })
                )),
                this.prisma.tournamentPayment.groupBy({
                    by: ['currency'],
                    where,
                    _sum: { amount: true },
                }),
            ]
            : [];
        const [items, total, ...adminSummary] = await Promise.all([
            this.prisma.tournamentPayment.findMany({
                where,
                include: paymentInclude,
                orderBy: { createdAt: 'desc' },
                skip: (page - 1) * pageSize,
                take: pageSize,
            }),
            this.prisma.tournamentPayment.count({ where }),
            ...statusCountQueries,
        ]);
        let statusCounts;
        let paymentTotals;
        if (includeStatusCounts) {
            statusCounts = Object.fromEntries(
                paymentStatuses.map((paymentStatus, index) => [
                    paymentStatus,
                    adminSummary[index + 1],
                ]),
            );
            statusCounts.all = adminSummary[0];
            paymentTotals = adminSummary[4].map(({ currency, _sum }) => ({
                currency,
                amount: _sum.amount?.toString() ?? '0',
            }));
        }
        return {
            items: items.map((item) => TournamentPayment.fromRecord(item)),
            ...(statusCounts ? { statusCounts } : {}),
            ...(paymentTotals ? { paymentTotals } : {}),
            pagination: {
                page,
                pageSize,
                total,
                pageCount: total === 0 ? 0 : Math.ceil(total / pageSize),
            },
        };
    }

    async listMine(userId, { page, pageSize }) {
        const where = {
            registration: {
                registeredBy: Number(userId),
            },
        };
        const [items, total] = await Promise.all([
            this.prisma.tournamentPayment.findMany({
                where,
                include: paymentInclude,
                orderBy: { createdAt: 'desc' },
                skip: (page - 1) * pageSize,
                take: pageSize,
            }),
            this.prisma.tournamentPayment.count({ where }),
        ]);
        return {
            items: items.map((item) => TournamentPayment.fromRecord(item)),
            pagination: {
                page,
                pageSize,
                total,
                pageCount: total === 0 ? 0 : Math.ceil(total / pageSize),
            },
        };
    }

    async listPending({ page, pageSize }) {
        return this.list({ status: 'submitted', page, pageSize });
    }

    async listAdmin({ status, page, pageSize }) {
        return this.list({ status, page, pageSize, includeStatusCounts: true });
    }

    async review({ adminId, paymentId, decision, rejectionReason, idempotency }) {
        if (!['approve', 'reject'].includes(decision)) {
            throw new PaymentError(400, 'Payment review decision must be approve or reject.');
        }

        const id = Number(paymentId);
        const reviewedAt = new Date();
        const reviewPayment = async (transaction) => {
            const existing = await transaction.tournamentPayment.findUnique({
                where: { id },
                select: { registrationId: true },
            });
            if (!existing) {
                throw new PaymentError(404, 'Payment not found.');
            }

            await transaction.$queryRaw`
                SELECT id FROM tournament_registrations WHERE id = ${existing.registrationId} FOR UPDATE
            `;

            const payment = await transaction.tournamentPayment.findUnique({
                where: { id },
                include: {
                    registration: {
                        include: {
                            status: { select: { name: true } },
                            members: { select: { userId: true } },
                        },
                    },
                },
            });
            if (payment.status !== 'submitted') {
                throw new PaymentError(409, 'Only submitted payments can be reviewed.');
            }
            if (payment.registration.status.name !== 'pending') {
                throw new PaymentError(409, 'Payment can only be reviewed for a pending registration.');
            }

            if (decision === 'approve') {
                const previouslyPaid = await transaction.tournamentPayment.findFirst({
                    where: {
                        registrationId: payment.registrationId,
                        status: 'paid',
                        id: { not: id },
                    },
                    select: { id: true },
                });
                if (previouslyPaid) {
                    throw new PaymentError(409, 'This registration already has a paid payment.');
                }

                const confirmedStatus = await transaction.tournamentRegistrationStatus.upsert({
                    where: { name: 'confirmed' },
                    update: {},
                    create: { name: 'confirmed' },
                });
                await transaction.tournamentRegistration.update({
                    where: { id: payment.registrationId },
                    data: { statusId: confirmedStatus.id },
                });
            }

            const reviewedPayment = await transaction.tournamentPayment.update({
                where: { id },
                data: {
                    status: decision === 'approve' ? 'paid' : 'rejected',
                    verifiedBy: Number(adminId),
                    verifiedAt: reviewedAt,
                    rejectionReason: decision === 'reject' ? rejectionReason : null,
                },
                include: paymentInclude,
            });
            const recipientIds = new Set([
                payment.registration.registeredBy,
                ...(payment.registration.members ?? []).map(({ userId }) => userId),
            ]);
            const notification = {
                title: decision === 'approve' ? 'Payment approved' : 'Payment rejected',
                message: decision === 'approve'
                    ? 'Your tournament registration payment has been approved and your registration is confirmed.'
                    : `Your tournament registration payment was rejected.${rejectionReason ? ` Reason: ${rejectionReason}` : ''}`,
                type: 'PAYMENT',
                relatedEntityType: 'TOURNAMENT_PAYMENT',
                relatedEntityId: id,
            };
            for (const userId of recipientIds) {
                if (userId) {
                    await this.notificationService.create(transaction, {
                        userId,
                        ...notification,
                    });
                }
            }
            return reviewedPayment;
        };
        const result = idempotency
            ? await executeIdempotently(this.prisma, {
                userId: Number(adminId),
                ...idempotency,
                responseStatus: 200,
                execute: reviewPayment,
                toResponse: (record) => TournamentPayment.fromRecord(record).toJSON(),
                fromResponse: TournamentPayment.fromJSON,
            })
            : await this.prisma.$transaction(reviewPayment, { isolationLevel: 'Serializable' });

        return result instanceof TournamentPayment ? result : TournamentPayment.fromRecord(result);
    }

    async findProofFilename(paymentId) {
        const payment = await this.prisma.tournamentPayment.findUnique({
            where: { id: Number(paymentId) },
            select: { proofImageUrl: true },
        });
        if (!payment) {
            throw new PaymentError(404, 'Payment not found.');
        }
        return payment.proofImageUrl;
    }

    async findMyProofFilename(userId, paymentId) {
        const payment = await this.prisma.tournamentPayment.findFirst({
            where: {
                id: Number(paymentId),
                registration: { registeredBy: Number(userId) },
            },
            select: { proofImageUrl: true },
        });
        if (!payment) {
            throw new PaymentError(404, 'Payment not found.');
        }
        return payment.proofImageUrl;
    }
}

module.exports = PrismaTournamentPaymentRepository;
