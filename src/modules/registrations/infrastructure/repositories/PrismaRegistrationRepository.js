const RegistrationRepository = require('../../domain/repositories/RegistrationRepository');
const Registration = require('../../domain/entities/Registration');
const executeIdempotently = require('../../../../shared/idempotency/executeIdempotently');
const PartnerInvitation = require('../../domain/entities/PartnerInvitation');
const RegistrationError = require('../../domain/errors/RegistrationError');
const PairingType = require('../../../tournaments/domain/enums/PairingType');
const RegistrationStatus = require('../../../tournaments/domain/enums/RegistrationStatus');
const RegistrationEligibilityService = require('../../domain/services/RegistrationEligibilityService');

const INVITATION_EXPIRY_HOURS = 48;
const ACTIVE_REGISTRATION_STATUSES = ['pending', 'confirmed'];
const DUPLICATE_PARTICIPATION_MESSAGE =
    'One or more players are already registered for this tournament category.';
const eligibilityService = new RegistrationEligibilityService();
const partnerInvitationInclude = {
    category: {
        include: {
            eventCategory: true,
            ageGroup: true,
            tournament: {
                select: { id: true, title: true },
            },
        },
    },
    inviter: {
        select: {
            id: true,
            name: true,
            email: true,
            emailVerifiedAt: true,
            profile: { select: { gender: true, birthday: true } },
            identityDocuments: { select: { verificationStatus: true } },
        },
    },
    invitedUser: {
        select: {
            id: true,
            name: true,
            email: true,
            emailVerifiedAt: true,
            profile: { select: { gender: true, birthday: true } },
            identityDocuments: { select: { verificationStatus: true } },
        },
    },
};

async function lockTournamentCategory(transaction, categoryId) {
    await transaction.$queryRaw`
        SELECT id FROM tournament_categories WHERE id = ${categoryId} FOR UPDATE
    `;
}

async function withParticipationConflictHandling(operation) {
    try {
        return await operation();
    } catch (error) {
        if (error?.code === 'P2002') {
            throw new RegistrationError(409, DUPLICATE_PARTICIPATION_MESSAGE);
        }
        if (error?.code === 'P2034') {
            throw new RegistrationError(409, 'Registration changed concurrently. Please retry.');
        }
        throw error;
    }
}

class PrismaRegistrationRepository extends RegistrationRepository {
    constructor(prisma, notificationService) {
        super();
        this.prisma = prisma;
        this.notificationService = notificationService;
    }

    async create({ userId, tournamentCategoryId, members = [], idempotency }) {
        const categoryId = Number(tournamentCategoryId);
        const ownerId = Number(userId);

        const uniqueMemberIds = [...new Set([
            ownerId,
            ...members.map((member) => Number(member)),
        ].filter((memberId) => Number.isInteger(memberId) && memberId > 0))];
        const createRegistration = async (transaction) => {
            await lockTournamentCategory(transaction, categoryId);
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
                throw new RegistrationError(404, 'Tournament category not found.');
            }
            const categoryRule = eligibilityService.validateCategory(category);

            if (categoryRule.pairingType !== PairingType.SINGLES) {
                throw new RegistrationError(
                    400,
                    'Doubles registrations require a partner invitation accepted by both players.',
                );
            }

            if (uniqueMemberIds.length !== 1) {
                throw new RegistrationError(400, 'Singles registrations require exactly one player.');
            }

            const player = await transaction.user.findUnique({
                where: { id: ownerId },
                select: {
                    id: true,
                    emailVerifiedAt: true,
                    profile: { select: { gender: true, birthday: true } },
                    identityDocuments: { select: { verificationStatus: true } },
                },
            });
            eligibilityService.validatePlayers(category, [player]);

            const duplicate = await transaction.tournamentRegistration.findFirst({
                where: {
                    tournamentCategoryId: categoryId,
                    status: { is: { name: { in: ACTIVE_REGISTRATION_STATUSES } } },
                    members: {
                        some: {
                            userId: { in: uniqueMemberIds },
                        },
                    },
                },
                select: { id: true },
            });

            if (duplicate) {
                throw new RegistrationError(
                    409, DUPLICATE_PARTICIPATION_MESSAGE,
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
                    members: {
                        create: uniqueMemberIds.map((memberId) => ({
                            userId: memberId,
                        })),
                    },
                },
                include: {
                    category: { include: { eventCategory: true } },
                    creator: {
                        select: { id: true, name: true },
                    },
                    status: true,
                    payments: { orderBy: { createdAt: 'desc' } },
                    members: {
                        include: {
                            user: {
                                select: { id: true, name: true, email: true },
                            },
                        },
                    },
                },
            });
            await this.notificationService.create(transaction, {
                userId: category.tournament.createdBy,
                title: 'New tournament registration',
                message: `${registration.creator.name} registered for ${category.tournament.title} - ${category.eventCategory.name}.`,
                type: 'REGISTRATION',
                relatedEntityType: 'TOURNAMENT_REGISTRATION',
                relatedEntityId: registration.id,
            });
            return registration;
        };
        const registrationPromise = idempotency
            ? executeIdempotently(this.prisma, {
                userId: ownerId,
                ...idempotency,
                responseStatus: 201,
                execute: createRegistration,
                toResponse: (record) => Registration.fromRecord(record).toJSON(),
                fromResponse: Registration.fromJSON,
            })
            : this.prisma.$transaction(createRegistration, { isolationLevel: 'Serializable' });
        const registration = await withParticipationConflictHandling(() => registrationPromise);

        return registration instanceof Registration ? registration : Registration.fromRecord(registration);
    }

    async createPartnerInvitation({ userId, tournamentCategoryId, partnerEmail }) {
        const inviterId = Number(userId);
        const categoryId = Number(tournamentCategoryId);
        const email = partnerEmail.trim().toLowerCase();
        const now = new Date();
        const expiresAt = new Date(now.getTime() + INVITATION_EXPIRY_HOURS * 60 * 60 * 1000);

        const invitation = await this.prisma.$transaction(async (transaction) => {
            await lockTournamentCategory(transaction, categoryId);
            const [category, inviter, invitedUser] = await Promise.all([
                transaction.tournamentCategory.findUnique({
                    where: { id: categoryId },
                    include: {
                        eventCategory: true,
                        ageGroup: true,
                        tournament: {
                            select: {
                                id: true,
                                title: true,
                                createdBy: true,
                                publicationStatus: true,
                            },
                        },
                    },
                }),
                transaction.user.findUnique({
                    where: { id: inviterId },
                    select: {
                        id: true,
                        emailVerifiedAt: true,
                        profile: { select: { gender: true, birthday: true } },
                        identityDocuments: { select: { verificationStatus: true } },
                    },
                }),
                transaction.user.findUnique({
                    where: { email },
                    select: {
                        id: true,
                        email: true,
                        emailVerifiedAt: true,
                        profile: { select: { gender: true, birthday: true } },
                        identityDocuments: { select: { verificationStatus: true } },
                    },
                }),
            ]);

            if (!category) {
                throw new RegistrationError(404, 'Tournament category not found.');
            }
            this.assertCategoryAcceptsRegistration(category);

            if (!inviter?.emailVerifiedAt) {
                throw new RegistrationError(403, 'Verify your email before inviting a partner.');
            }
            if (!invitedUser) {
                throw new RegistrationError(404, 'The invited player must have an account.');
            }
            if (!invitedUser.emailVerifiedAt) {
                throw new RegistrationError(409, 'The invited player must verify their email before being invited.');
            }
            if (inviterId === invitedUser.id) {
                throw new RegistrationError(400, 'You cannot invite yourself as a partner.');
            }
            eligibilityService.validateIdentityVerification([inviter, invitedUser]);
            eligibilityService.validatePlayerAges(category, [inviter, invitedUser]);

            const playerIds = [inviterId, invitedUser.id];
            const existingRegistration = await transaction.tournamentRegistration.findFirst({
                where: {
                    tournamentCategoryId: categoryId,
                    status: { is: { name: { in: ACTIVE_REGISTRATION_STATUSES } } },
                    members: { some: { userId: { in: playerIds } } },
                },
                select: { id: true },
            });
            if (existingRegistration) {
                throw new RegistrationError(
                    409,
                    'One or more players are already registered for this tournament category.',
                );
            }

            const existingInvitation = await transaction.tournamentPartnerInvitation.findFirst({
                where: {
                    tournamentCategoryId: categoryId,
                    status: 'pending',
                    expiresAt: { gt: now },
                    OR: [
                        { invitedBy: { in: playerIds } },
                        { invitedUserId: { in: playerIds } },
                    ],
                },
                select: { id: true },
            });
            if (existingInvitation) {
                throw new RegistrationError(
                    409,
                    'One or more players already have a pending partner invitation for this category.',
                );
            }

            const invitation = await transaction.tournamentPartnerInvitation.create({
                data: {
                    tournamentCategoryId: categoryId,
                    invitedBy: inviterId,
                    invitedUserId: invitedUser.id,
                    expiresAt,
                },
                include: partnerInvitationInclude,
            });
            await this.notificationService.create(transaction, {
                userId: invitedUser.id,
                title: 'Partner invitation received',
                message: `${inviter.name} invited you to join ${category.tournament.title} - ${category.eventCategory.name}.`,
                type: 'PARTNER_INVITATION',
                relatedEntityType: 'PARTNER_INVITATION',
                relatedEntityId: invitation.id,
            });
            return invitation;
        }, { isolationLevel: 'Serializable' });

        return PartnerInvitation.fromRecord(invitation);
    }

    async listPartnerInvitations(userId, direction, {
        page = 1,
        pageSize = 20,
        status = 'all',
    } = {}) {
        const user = Number(userId);
        const pageNumber = Number(page);
        const limit = Number(pageSize);
        const skip = (pageNumber - 1) * limit;
        const now = new Date();
        const ownershipFilter = direction === 'received'
            ? { invitedUserId: user }
            : { invitedBy: user };

        await this.prisma.tournamentPartnerInvitation.updateMany({
            where: {
                ...ownershipFilter,
                status: 'pending',
                expiresAt: { lte: now },
            },
            data: {
                status: 'expired',
                respondedAt: now,
            },
        });

        const where = {
            ...ownershipFilter,
            ...(status === 'all' ? {} : { status }),
        };
        const [items, total] = await Promise.all([
            this.prisma.tournamentPartnerInvitation.findMany({
                where,
                include: partnerInvitationInclude,
                orderBy: { createdAt: 'desc' },
                skip,
                take: limit,
            }),
            this.prisma.tournamentPartnerInvitation.count({ where }),
        ]);

        return {
            items: items.map((item) => PartnerInvitation.fromRecord(item)),
            pagination: {
                page: pageNumber,
                pageSize: limit,
                total,
                pageCount: total === 0 ? 0 : Math.ceil(total / limit),
            },
        };
    }

    async listCategoryPartnerInvitations(tournamentCategoryId, {
        page = 1,
        pageSize = 20,
        status = 'all',
    } = {}) {
        const categoryId = Number(tournamentCategoryId);
        const category = await this.prisma.tournamentCategory.findUnique({
            where: { id: categoryId },
            select: { id: true },
        });
        if (!category) {
            throw new RegistrationError(404, 'Tournament category not found.');
        }

        const now = new Date();
        await this.prisma.tournamentPartnerInvitation.updateMany({
            where: {
                tournamentCategoryId: categoryId,
                status: 'pending',
                expiresAt: { lte: now },
            },
            data: {
                status: 'expired',
                respondedAt: now,
            },
        });

        const where = {
            tournamentCategoryId: categoryId,
            ...(status === 'all' ? {} : { status }),
        };
        const [items, total] = await Promise.all([
            this.prisma.tournamentPartnerInvitation.findMany({
                where,
                include: partnerInvitationInclude,
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                skip: (page - 1) * pageSize,
                take: pageSize,
            }),
            this.prisma.tournamentPartnerInvitation.count({ where }),
        ]);

        return {
            items: items.map((item) => PartnerInvitation.fromRecord(item)),
            pagination: {
                page,
                pageSize,
                total,
                pageCount: total === 0 ? 0 : Math.ceil(total / pageSize),
            },
        };
    }

    async acceptPartnerInvitation(userId, invitationId, idempotency) {
        const playerId = Number(userId);
        const id = Number(invitationId);
        const now = new Date();
        const acceptInvitation = async (transaction) => {
            const invitationRows = await transaction.$queryRaw`
                SELECT tournamentCategoryId
                FROM tournament_partner_invitations
                WHERE id = ${id}
                FOR UPDATE
            `;
            if (!invitationRows.length) {
                throw new RegistrationError(404, 'Partner invitation not found.');
            }
            const categoryId = Number(invitationRows[0].tournamentCategoryId);
            await lockTournamentCategory(transaction, categoryId);
            const invitation = await transaction.tournamentPartnerInvitation.findUnique({
                where: { id },
                include: {
                    ...partnerInvitationInclude,
                    category: {
                        include: {
                            ...partnerInvitationInclude.category.include,
                            tournament: {
                                select: {
                                    id: true,
                                    title: true,
                                    createdBy: true,
                                    publicationStatus: true,
                                },
                            },
                        },
                    },
                },
            });

            if (!invitation) {
                throw new RegistrationError(404, 'Partner invitation not found.');
            }
            if (invitation.invitedUserId !== playerId) {
                throw new RegistrationError(403, 'Only the invited player can accept this invitation.');
            }
            if (invitation.status !== 'pending') {
                throw new RegistrationError(409, 'Only pending partner invitations can be accepted.');
            }
            if (invitation.expiresAt <= now) {
                await transaction.tournamentPartnerInvitation.update({
                    where: { id },
                    data: { status: 'expired', respondedAt: now },
                });
                return { expired: true };
            }

            const categoryRule = eligibilityService.validateCategory(invitation.category);
            if (categoryRule.pairingType === PairingType.SINGLES) {
                throw new RegistrationError(400, 'Partner invitations require a doubles category.');
            }

            const playerIds = [invitation.invitedBy, invitation.invitedUserId];
            const existingRegistration = await transaction.tournamentRegistration.findFirst({
                where: {
                    tournamentCategoryId: invitation.tournamentCategoryId,
                    status: { is: { name: { in: ACTIVE_REGISTRATION_STATUSES } } },
                    members: { some: { userId: { in: playerIds } } },
                },
                select: { id: true },
            });
            if (existingRegistration) {
                throw new RegistrationError(409, DUPLICATE_PARTICIPATION_MESSAGE);
            }

            eligibilityService.validatePlayers(invitation.category, [
                invitation.inviter,
                invitation.invitedUser,
            ]);

            const otherPendingInvitation = await transaction.tournamentPartnerInvitation.findFirst({
                where: {
                    id: { not: id },
                    tournamentCategoryId: invitation.tournamentCategoryId,
                    status: 'pending',
                    expiresAt: { gt: now },
                    OR: [
                        { invitedBy: { in: playerIds } },
                        { invitedUserId: { in: playerIds } },
                    ],
                },
                select: { id: true },
            });
            if (otherPendingInvitation) {
                throw new RegistrationError(
                    409,
                    'One or more players already have another pending partner invitation for this category.',
                );
            }

            const status = await transaction.tournamentRegistrationStatus.upsert({
                where: { name: 'pending' },
                update: {},
                create: { name: 'pending' },
            });
            const registration = await transaction.tournamentRegistration.create({
                data: {
                    tournamentCategoryId: invitation.tournamentCategoryId,
                    registeredBy: invitation.invitedBy,
                    statusId: status.id,
                    members: {
                        create: playerIds.map((memberId) => ({
                            userId: memberId,
                        })),
                    },
                },
                include: {
                    category: {
                        include: {
                            eventCategory: true,
                            tournament: { select: { id: true, title: true } },
                        },
                    },
                    creator: { select: { id: true, name: true } },
                    status: true,
                    payments: { orderBy: { createdAt: 'desc' } },
                    members: {
                        include: {
                            user: { select: { id: true, name: true, email: true } },
                        },
                    },
                },
            });
            await this.notificationService.create(transaction, {
                userId: invitation.category.tournament.createdBy,
                title: 'New tournament registration',
                message: `${invitation.inviter.name} registered for ${invitation.category.tournament.title} - ${invitation.category.eventCategory.name}.`,
                type: 'REGISTRATION',
                relatedEntityType: 'TOURNAMENT_REGISTRATION',
                relatedEntityId: registration.id,
            });

            const updated = await transaction.tournamentPartnerInvitation.updateMany({
                where: {
                    id,
                    invitedUserId: playerId,
                    status: 'pending',
                    expiresAt: { gt: now },
                },
                data: {
                    status: 'accepted',
                    respondedAt: now,
                    registrationId: registration.id,
                },
            });
            if (updated.count !== 1) {
                throw new RegistrationError(409, 'This partner invitation is no longer pending.');
            }

            return { registration };
        };
        const resultPromise = idempotency
            ? executeIdempotently(this.prisma, {
                userId: playerId,
                ...idempotency,
                responseStatus: (result) => result.expired ? 410 : 201,
                execute: acceptInvitation,
                toResponse: (result) => result.expired
                    ? { expired: true }
                    : { registration: Registration.fromRecord(result.registration).toJSON() },
                fromResponse: (response) => {
                    if (response.expired) {
                        throw new RegistrationError(410, 'This partner invitation has expired.');
                    }
                    return { registration: Registration.fromJSON(response.registration) };
                },
            })
            : this.prisma.$transaction(acceptInvitation, { isolationLevel: 'Serializable' });
        const result = await withParticipationConflictHandling(() => resultPromise);

        if (result.expired) {
            throw new RegistrationError(410, 'This partner invitation has expired.');
        }
        return result.registration instanceof Registration
            ? result.registration
            : Registration.fromRecord(result.registration);
    }

    async declinePartnerInvitation(userId, invitationId) {
        return this.updatePartnerInvitationStatus(userId, invitationId, 'declined');
    }

    async cancelPartnerInvitation(userId, invitationId) {
        return this.updatePartnerInvitationStatus(userId, invitationId, 'cancelled');
    }

    async cancelRejectedDoublesRegistration(userId, registrationId) {
        const ownerId = Number(userId);
        const id = Number(registrationId);
        return this.prisma.$transaction(async (transaction) => {
            const rows = await transaction.$queryRaw`
                SELECT id FROM tournament_registrations WHERE id = ${id} FOR UPDATE
            `;
            if (!rows.length) {
                throw new RegistrationError(404, 'Registration not found.');
            }

            const registration = await transaction.tournamentRegistration.findUnique({
                where: { id },
                include: {
                    status: { select: { name: true } },
                    category: {
                        include: {
                            eventCategory: {
                                select: { name: true, pairingType: true },
                            },
                            tournament: { select: { title: true } },
                        },
                    },
                    members: { select: { userId: true } },
                    payments: {
                        orderBy: { createdAt: 'desc' },
                        select: { status: true },
                    },
                },
            });
            if (!registration || registration.registeredBy !== ownerId) {
                throw new RegistrationError(404, 'Registration not found.');
            }
            if (
                ![PairingType.DOUBLES, PairingType.MIXED_DOUBLES]
                    .includes(registration.category.eventCategory.pairingType)
            ) {
                throw new RegistrationError(400, 'Only doubles registrations can change partners.');
            }
            if (registration.status.name !== 'pending') {
                throw new RegistrationError(409, 'Only pending doubles registrations can change partners.');
            }
            if (
                registration.payments[0]?.status !== 'rejected' ||
                registration.payments.some(({ status }) => ['submitted', 'paid'].includes(status))
            ) {
                throw new RegistrationError(
                    409,
                    'Partner changes are only allowed after a payment has been rejected.',
                );
            }

            const cancelledStatus = await transaction.tournamentRegistrationStatus.upsert({
                where: { name: 'cancelled' },
                update: {},
                create: { name: 'cancelled' },
            });
            const updated = await transaction.tournamentRegistration.update({
                where: { id },
                data: { statusId: cancelledStatus.id },
                include: {
                    category: {
                        include: {
                            eventCategory: true,
                            tournament: { select: { id: true, title: true } },
                        },
                    },
                    creator: { select: { id: true, name: true } },
                    status: true,
                    payments: { orderBy: { createdAt: 'desc' } },
                    members: {
                        include: {
                            user: { select: { id: true, name: true, email: true } },
                        },
                    },
                },
            });

            for (const { userId: memberId } of registration.members) {
                await this.notificationService.create(transaction, {
                    userId: memberId,
                    title: 'Doubles registration cancelled',
                    message: `Your registration for ${registration.category.tournament.title} - ${registration.category.eventCategory.name} was cancelled so a new partner can be invited. The rejected payment remains in your history.`,
                    type: 'REGISTRATION',
                    relatedEntityType: 'TOURNAMENT_REGISTRATION',
                    relatedEntityId: id,
                });
            }

            return Registration.fromRecord(updated);
        }, { isolationLevel: 'Serializable' });
    }

    async updatePartnerInvitationStatus(userId, invitationId, status) {
        const playerId = Number(userId);
        const id = Number(invitationId);
        const now = new Date();
        const result = await this.prisma.$transaction(async (transaction) => {
            const invitation = await transaction.tournamentPartnerInvitation.findUnique({
                where: { id },
            });

            if (!invitation) {
                throw new RegistrationError(404, 'Partner invitation not found.');
            }
            const expectedUserId = status === 'declined'
                ? invitation.invitedUserId
                : invitation.invitedBy;
            if (expectedUserId !== playerId) {
                const actor = status === 'declined' ? 'invited player' : 'inviter';
                throw new RegistrationError(403, `Only the ${actor} can ${status} this invitation.`);
            }
            if (invitation.status !== 'pending') {
                throw new RegistrationError(409, 'Only pending partner invitations can be updated.');
            }
            if (invitation.expiresAt <= now) {
                await transaction.tournamentPartnerInvitation.update({
                    where: { id },
                    data: { status: 'expired', respondedAt: now },
                });
                return { expired: true };
            }

            const updated = await transaction.tournamentPartnerInvitation.updateMany({
                where: {
                    id,
                    status: 'pending',
                    expiresAt: { gt: now },
                },
                data: { status, respondedAt: now },
            });
            if (updated.count !== 1) {
                throw new RegistrationError(409, 'This partner invitation is no longer pending.');
            }

            return {
                invitation: await transaction.tournamentPartnerInvitation.findUnique({
                    where: { id },
                    include: partnerInvitationInclude,
                }),
            };
        }, { isolationLevel: 'Serializable' });

        if (result.expired) {
            throw new RegistrationError(410, 'This partner invitation has expired.');
        }
        return PartnerInvitation.fromRecord(result.invitation);
    }

    assertCategoryAcceptsRegistration(category) {
        const rule = eligibilityService.validateCategory(category);
        if (![PairingType.DOUBLES, PairingType.MIXED_DOUBLES].includes(rule.pairingType)) {
            throw new RegistrationError(400, 'Partner invitations are only available for doubles categories.');
        }
    }

    async findById(id) {
        const registration = await this.prisma.tournamentRegistration.findUnique({
            where: { id: Number(id) },
            include: {
                category: { include: { eventCategory: true } },
                creator: { select: { id: true, name: true } },
                status: true,
                payments: { orderBy: { createdAt: 'desc' } },
                members: {
                    include: {
                        user: { select: { id: true, name: true, email: true } },
                    },
                },
            },
        });

        if (!registration) {
            throw new RegistrationError(404, 'Registration not found.');
        }

        return Registration.fromRecord(registration);
    }

    async updateStatus(registrationId, { status, reason }) {
        const id = Number(registrationId);
        return this.prisma.$transaction(async (transaction) => {
            const rows = await transaction.$queryRaw`
                SELECT id FROM tournament_registrations WHERE id = ${id} FOR UPDATE
            `;
            if (!rows.length) {
                throw new RegistrationError(404, 'Registration not found.');
            }

            const registration = await transaction.tournamentRegistration.findUnique({
                where: { id },
                include: {
                    status: { select: { name: true } },
                    category: {
                        include: {
                            eventCategory: { select: { name: true } },
                            tournament: { select: { title: true } },
                        },
                    },
                    members: { select: { userId: true } },
                    payments: { select: { status: true } },
                },
            });
            const isConfirmedRejection = (
                status === 'rejected'
                && registration.status.name === 'confirmed'
                && registration.payments.some(({ status: paymentStatus }) => paymentStatus === 'paid')
            );
            if (registration.status.name !== 'pending' && !isConfirmedRejection) {
                throw new RegistrationError(
                    409,
                    'Only pending registrations or confirmed registrations with a paid payment can be rejected; only pending registrations can be cancelled.',
                );
            }
            if (registration.status.name === 'pending' && registration.payments.some(({ status: paymentStatus }) => (
                ['submitted', 'paid'].includes(paymentStatus)
            ))) {
                throw new RegistrationError(
                    409,
                    'Review or reject the submitted payment before changing registration status.',
                );
            }

            const statusRecord = await transaction.tournamentRegistrationStatus.upsert({
                where: { name: status },
                update: {},
                create: { name: status },
            });
            const updated = await transaction.tournamentRegistration.update({
                where: { id },
                data: { statusId: statusRecord.id },
                include: {
                    category: {
                        include: {
                            eventCategory: true,
                            tournament: { select: { id: true, title: true } },
                        },
                    },
                    creator: { select: { id: true, name: true } },
                    status: true,
                    payments: { orderBy: { createdAt: 'desc' } },
                    members: {
                        include: {
                            user: { select: { id: true, name: true, email: true } },
                        },
                    },
                },
            });

            const recipients = new Set(registration.members.map(({ userId }) => userId));
            const statusLabel = status === 'rejected' ? 'rejected' : 'cancelled';
            const message = `Your registration for ${registration.category.tournament.title} - ${registration.category.eventCategory.name} was ${statusLabel}.${reason ? ` Reason: ${reason}` : ''}`;
            for (const userId of recipients) {
                await this.notificationService.create(transaction, {
                    userId,
                    title: `Registration ${statusLabel}`,
                    message,
                    type: 'REGISTRATION',
                    relatedEntityType: 'TOURNAMENT_REGISTRATION',
                    relatedEntityId: id,
                });
            }

            return Registration.fromRecord(updated);
        }, { isolationLevel: 'Serializable' });
    }

    async listStatuses() {
        return this.prisma.tournamentRegistrationStatus.findMany({
            orderBy: { id: 'asc' },
        });
    }

    async listAdmin({ status = 'all', page = 1, pageSize = 20 } = {}) {
        const pageNumber = Number(page);
        const limit = Number(pageSize);
        const where = status === 'all' ? {} : { status: { is: { name: status } } };
        const registrationStatuses = [
            'pending',
            'confirmed',
            'rejected',
            'cancelled',
            'waitlisted',
        ];
        const [items, allCount, ...statusTotals] = await Promise.all([
            this.prisma.tournamentRegistration.findMany({
                where,
                include: {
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
                    status: true,
                    payments: { orderBy: { createdAt: 'desc' } },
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
                orderBy: { registeredAt: 'desc' },
                skip: (pageNumber - 1) * limit,
                take: limit,
            }),
            this.prisma.tournamentRegistration.count({ where: {} }),
            ...registrationStatuses.map((registrationStatus) => (
                this.prisma.tournamentRegistration.count({
                    where: { status: { is: { name: registrationStatus } } },
                })
            )),
        ]);
        const statusCounts = Object.fromEntries(
            registrationStatuses.map((registrationStatus, index) => [
                registrationStatus,
                statusTotals[index],
            ]),
        );
        statusCounts.all = allCount;
        const total = status === 'all' ? allCount : statusCounts[status];

        return {
            items: items.map((item) => Registration.fromRecord(item)),
            statusCounts,
            pagination: {
                page: pageNumber,
                pageSize: limit,
                total,
                pageCount: total === 0 ? 0 : Math.ceil(total / limit),
            },
        };
    }

    async listByUser(userId, { page = 1, pageSize = 20 } = {}) {
        const pageNumber = Number(page);
        const limit = Number(pageSize);
        const skip = (pageNumber - 1) * limit;
        const ownerId = Number(userId);

        const [items, total] = await Promise.all([
            this.prisma.tournamentRegistration.findMany({
                where: {
                    OR: [
                        { registeredBy: ownerId },
                        { members: { some: { userId: ownerId } } },
                    ],
                },
                include: {
                    category: {
                        include: {
                            eventCategory: true,
                            ageGroup: true,
                            tournament: { select: { id: true, title: true } },
                        },
                    },
                    creator: { select: { id: true, name: true } },
                    status: true,
                    payments: { orderBy: { createdAt: 'desc' } },
                    members: {
                        include: {
                            user: { select: { id: true, name: true, email: true } },
                        },
                    },
                },
                orderBy: { registeredAt: 'desc' },
                skip,
                take: limit,
            }),
            this.prisma.tournamentRegistration.count({
                where: {
                    OR: [
                        { registeredBy: ownerId },
                        { members: { some: { userId: ownerId } } },
                    ],
                },
            }),
        ]);

        return {
            items: items.map((item) => Registration.fromRecord(item)),
            pagination: {
                page: pageNumber,
                pageSize: limit,
                total,
                pageCount: total === 0 ? 0 : Math.ceil(total / limit),
            },
        };
    }
}

module.exports = PrismaRegistrationRepository;
