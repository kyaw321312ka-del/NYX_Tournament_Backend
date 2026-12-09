const TournamentRepository = require('../../domain/repositories/TournamentRepository');
const Tournament = require('../../domain/entities/Tournament');
const TournamentError = require('../../domain/errors/TournamentError');
const PublicationStatus = require('../../domain/enums/PublicationStatus');

const tournamentInclude = {
    creator: { select: { id: true, name: true } },
    venues: { orderBy: { id: 'asc' } },
    rules: { orderBy: { sortOrder: 'asc' } },
    categories: {
        orderBy: { id: 'asc' },
        include: {
            eventCategory: { select: { categoryCode: true, name: true, pairingType: true } },
            ageGroup: {
                select: {
                    id: true,
                    name: true,
                    age: true,
                },
            },
            drawConfiguration: {
                select: {
                    drawFormat: true,
                    seedingMethod: true,
                    groupCount: true,
                    qualifiersPerGroup: true,
                    thirdPlaceMatch: true,
                },
            },
            pointTiers: { orderBy: { position: 'asc' } },
        },
    },
};

function normalizeCategoryName(name) {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeAgeGroupName(name) {
    return name.toLowerCase();
}

async function resolveTournamentCategories(database, categories) {
    if (!categories.length) return [];

    const definitions = await database.category.findMany({
        where: { categoryCode: { in: [...new Set(categories.map(({ categoryCode }) => categoryCode))] } },
        select: { id: true, categoryCode: true, name: true, pairingType: true },
    });
    const definitionsByCode = new Map(
        definitions.map((definition) => [definition.categoryCode, definition]),
    );

    const ageGroupsByName = new Map();
    for (const { ageGroup } of categories) {
        if (!ageGroup) continue;
        const key = JSON.stringify([normalizeAgeGroupName(ageGroup.name), ageGroup.age]);
        const existing = ageGroupsByName.get(key);
        ageGroupsByName.set(key, ageGroup);
    }

    const ageGroupIds = new Map();
    for (const [key, ageGroup] of ageGroupsByName) {
        const record = await database.ageGroup.upsert({
            where: {
                name_age: { name: ageGroup.name, age: ageGroup.age },
            },
            create: {
                name: ageGroup.name,
                age: ageGroup.age,
            },
            update: {},
        });
        ageGroupIds.set(key, record.id);
    }

    const resolvedCategories = categories.map(({
        categoryCode,
        categoryName,
        pairingType,
        ageGroup,
        ...category
    }) => {
        const definition = definitionsByCode.get(categoryCode);
        if (!definition) {
            throw new TournamentError(400, `Unknown tournament category code: ${categoryCode}.`);
        }
        if (normalizeCategoryName(categoryName) !== normalizeCategoryName(definition.name)) {
            throw new TournamentError(400, `Category name does not match code ${categoryCode}.`);
        }
        if (pairingType !== definition.pairingType) {
            throw new TournamentError(400, `Pairing type does not match category ${categoryCode}.`);
        }

        return {
            ...category,
            categoryId: definition.id,
            ageGroupId: ageGroup
                ? ageGroupIds.get(JSON.stringify([normalizeAgeGroupName(ageGroup.name), ageGroup.age]))
                : null,
        };
    });

    const categoryKeys = new Set();
    for (const [index, category] of resolvedCategories.entries()) {
        const key = JSON.stringify([
            category.categoryId,
            categories[index].ageGroup
                ? JSON.stringify([
                    normalizeAgeGroupName(categories[index].ageGroup.name),
                    categories[index].ageGroup.age,
                ])
                : null,
        ]);
        if (categoryKeys.has(key)) {
            throw new TournamentError(400, 'A category cannot be added more than once with the same age group.');
        }
        categoryKeys.add(key);
    }

    return resolvedCategories;
}

function getTournamentCategoryKey(category) {
    return JSON.stringify([category.categoryId, category.ageGroupId ?? null]);
}

async function notifyTournamentParticipants(notificationService, transaction, tournamentId, title, message) {
    const registrations = await transaction.tournamentRegistration.findMany({
        where: {
            category: { is: { tournamentId } },
            status: { is: { name: { in: ['pending', 'confirmed'] } } },
        },
        select: { members: { select: { userId: true } } },
    });
    const userIds = new Set(registrations.flatMap(({ members }) => (
        members.map(({ userId }) => userId)
    )));

    for (const userId of userIds) {
        await notificationService.create(transaction, {
            userId,
            title,
            message,
            type: 'TOURNAMENT',
            relatedEntityType: 'TOURNAMENT',
            relatedEntityId: tournamentId,
        });
    }
}

async function updateTournamentCategories(transaction, tournamentId, categories) {
    const resolvedCategories = await resolveTournamentCategories(transaction, categories);
    const existingCategories = await transaction.tournamentCategory.findMany({
        where: { tournamentId },
        select: { id: true, categoryId: true, ageGroupId: true },
    });
    const existingByKey = new Map(
        existingCategories.map((category) => [getTournamentCategoryKey(category), category]),
    );
    const updatedKeys = new Set();

    for (const resolvedCategory of resolvedCategories) {
        const { pointTiers, drawConfiguration, ...categoryData } = resolvedCategory;
        const key = getTournamentCategoryKey(categoryData);
        const existing = existingByKey.get(key);
        updatedKeys.add(key);

        if (existing) {
            await transaction.tournamentCategory.update({
                where: { id: existing.id },
                data: {
                    ...categoryData,
                    ...(drawConfiguration
                        ? {
                            drawConfiguration: {
                                upsert: {
                                    create: drawConfiguration,
                                    update: drawConfiguration,
                                },
                            },
                        }
                        : {}),
                    pointTiers: {
                        deleteMany: {},
                        create: pointTiers ?? [],
                    },
                },
            });
        } else {
            await transaction.tournamentCategory.create({
                data: {
                    tournamentId,
                    ...categoryData,
                    drawConfiguration: drawConfiguration
                        ? { create: drawConfiguration }
                        : { create: { drawFormat: 'SINGLE_ELIMINATION', seedingMethod: 'MANUAL' } },
                    pointTiers: pointTiers?.length ? { create: pointTiers } : undefined,
                },
            });
        }
    }

    for (const category of existingCategories) {
        if (updatedKeys.has(getTournamentCategoryKey(category))) continue;

        const [registrationCount, invitationCount, drawCount, awardCount] = await Promise.all([
            transaction.tournamentRegistration.count({
                where: { tournamentCategoryId: category.id },
            }),
            transaction.tournamentPartnerInvitation.count({
                where: { tournamentCategoryId: category.id },
            }),
            transaction.tournamentDraw.count({
                where: { tournamentCategoryId: category.id },
            }),
            transaction.tournamentRankingPointAward.count({
                where: { tournamentCategoryId: category.id },
            }),
        ]);
        if (registrationCount + invitationCount + drawCount + awardCount > 0) {
            throw new TournamentError(
                409,
                'A tournament category with registrations, invitations, draws, or awards cannot be removed.',
            );
        }

        await transaction.tournamentCategory.delete({ where: { id: category.id } });
    }
}

function isTournamentTitleConflict(error) {
    if (error?.code !== 'P2002') return false;
    const target = error.meta?.target;
    const targetFields = Array.isArray(target) ? target : [target];
    return targetFields.some((field) => (
        typeof field === 'string' && field.toLowerCase().includes('title')
    ));
}

async function ensureUniqueTournamentTitle(database, title, excludeId = null) {
    const existing = await database.tournament.findFirst({
        where: {
            title,
            ...(excludeId === null ? {} : { id: { not: excludeId } }),
        },
        select: { id: true },
    });
    if (existing) {
        throw new TournamentError(409, 'A tournament with this title already exists.');
    }
}

class PrismaTournamentRepository extends TournamentRepository {
    constructor(prisma, notificationService) {
        super();
        this.prisma = prisma;
        this.notificationService = notificationService;
    }

    async create(createdBy, data) {
        try {
            return await this.prisma.$transaction(async (transaction) => {
                await ensureUniqueTournamentTitle(transaction, data.title);
                const created = await transaction.tournament.create({
                    data: {
                        createdBy,
                        title: data.title,
                        bannerUrl: data.bannerUrl,
                        description: data.description,
                        startDate: new Date(data.startDate),
                        endDate: new Date(data.endDate),
                        rankingPointsPool: data.rankingPointsPool,
                        venues: data.venues.length ? { create: data.venues } : undefined,
                        rules: data.rules.length ? { create: data.rules } : undefined,
                    },
                    select: { id: true },
                });
                const categories = await resolveTournamentCategories(transaction, data.categories);
                for (const category of categories) {
                    const { pointTiers, drawConfiguration, ...categoryData } = category;
                    await transaction.tournamentCategory.create({
                        data: {
                            tournamentId: created.id,
                            ...categoryData,
                            drawConfiguration: drawConfiguration
                                ? { create: drawConfiguration }
                                : { create: { drawFormat: 'SINGLE_ELIMINATION', seedingMethod: 'MANUAL' } },
                            pointTiers: pointTiers?.length ? { create: pointTiers } : undefined,
                        },
                    });
                }

                const record = await transaction.tournament.findUnique({
                    where: { id: created.id },
                    include: tournamentInclude,
                });
                return Tournament.fromRecord(record);
            });
        } catch (error) {
            if (isTournamentTitleConflict(error)) {
                throw new TournamentError(409, 'A tournament with this title already exists.');
            }
            throw error;
        }
    }

    async findById(id) {
        const record = await this.prisma.tournament.findUnique({
            where: { id },
            include: tournamentInclude,
        });
        return Tournament.fromRecord(record);
    }

    async list({ page, pageSize, userId }) {
        const visibilityFilter = userId === null
            ? { publicationStatus: PublicationStatus.PUBLISHED }
            : {
                OR: [
                    { publicationStatus: PublicationStatus.PUBLISHED },
                    { createdBy: userId },
                ],
            };
        const [records, total] = await this.prisma.$transaction([
            this.prisma.tournament.findMany({
                where: visibilityFilter,
                orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
                skip: (page - 1) * pageSize,
                take: pageSize,
                include: tournamentInclude,
            }),
            this.prisma.tournament.count({ where: visibilityFilter }),
        ]);
        return {
            items: records.map(Tournament.fromRecord),
            pagination: { page, pageSize, total, pageCount: Math.ceil(total / pageSize) },
        };
    }

    async listAll({ page, pageSize }) {
        const [records, total] = await this.prisma.$transaction([
            this.prisma.tournament.findMany({
                orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
                skip: (page - 1) * pageSize,
                take: pageSize,
                include: tournamentInclude,
            }),
            this.prisma.tournament.count(),
        ]);
        return {
            items: records.map(Tournament.fromRecord),
            pagination: { page, pageSize, total, pageCount: Math.ceil(total / pageSize) },
        };
    }

    async updateOwned(id, userId, data) {
        const existing = await this.prisma.tournament.findFirst({
            where: { id, createdBy: userId },
            select: {
                id: true,
                publicationStatus: true,
                startDate: true,
                endDate: true,
                bannerUrl: true,
            },
        });
        if (!existing) {
            throw new TournamentError(404, 'Tournament not found.');
        }
        if (
            existing.publicationStatus !== PublicationStatus.DRAFT
            && existing.publicationStatus !== PublicationStatus.UNPUBLISHED
        ) {
            throw new TournamentError(409, 'Only draft or unpublished tournaments can be edited.');
        }
        if (data.title !== undefined) {
            try {
                await ensureUniqueTournamentTitle(this.prisma, data.title, id);
            } catch (error) {
                if (error instanceof TournamentError) throw error;
                if (isTournamentTitleConflict(error)) {
                    throw new TournamentError(409, 'A tournament with this title already exists.');
                }
                throw error;
            }
        }
        const startDate = data.startDate ? new Date(data.startDate) : existing.startDate;
        const endDate = data.endDate ? new Date(data.endDate) : existing.endDate;
        if (endDate < startDate) {
            throw new TournamentError(400, 'End date must be on or after start date.');
        }

        const scalarData = {};
        for (const field of ['title', 'bannerUrl', 'description', 'rankingPointsPool']) {
            if (data[field] !== undefined) {
                scalarData[field] = data[field];
            }
        }
        if (data.startDate !== undefined) scalarData.startDate = new Date(data.startDate);
        if (data.endDate !== undefined) scalarData.endDate = new Date(data.endDate);

        let record;
        try {
            record = await this.prisma.$transaction(async (transaction) => {
                if (data.title !== undefined) {
                    await ensureUniqueTournamentTitle(transaction, data.title, id);
                }
                const createData = { ...scalarData };
                for (const [field, model] of [
                    ['venues', 'tournamentVenue'],
                    ['rules', 'tournamentRule'],
                ]) {
                    if (data[field] !== undefined) {
                        await transaction[model].deleteMany({ where: { tournamentId: id } });
                        createData[field] = { create: data[field] };
                    }
                }
                if (data.categories !== undefined) {
                    await updateTournamentCategories(transaction, id, data.categories);
                }
                const tournament = await transaction.tournament.update({
                    where: { id },
                    data: createData,
                    include: tournamentInclude,
                });
                await notifyTournamentParticipants(
                    this.notificationService,
                    transaction,
                    id,
                    'Tournament updated',
                    `${tournament.title} has been updated.`,
                );
                return {
                    tournament,
                    previousBannerUrl: existing.bannerUrl,
                };
            });
        } catch (error) {
            if (isTournamentTitleConflict(error)) {
                throw new TournamentError(409, 'A tournament with this title already exists.');
            }
            throw error;
        }
        return {
            tournament: Tournament.fromRecord(record.tournament),
            previousBannerUrl: record.previousBannerUrl,
        };
    }

    async publishOwned(id, userId) {
        const existing = await this.prisma.tournament.findUnique({
            where: { id },
            select: { id: true, createdBy: true, publicationStatus: true },
        });
        if (!existing || existing.createdBy !== userId) {
            throw new TournamentError(404, 'Tournament not found.');
        }
        if (existing.publicationStatus === PublicationStatus.PUBLISHED) {
            throw new TournamentError(409, 'Tournament is already published.');
        }

        const record = await this.prisma.$transaction(async (transaction) => {
            const published = await transaction.tournament.update({
                where: { id },
                data: { publicationStatus: PublicationStatus.PUBLISHED },
                include: tournamentInclude,
            });
            await notifyTournamentParticipants(
                this.notificationService,
                transaction,
                id,
                'Tournament published',
                `${published.title} is now published.`,
            );
            return published;
        });
        return Tournament.fromRecord(record);
    }

    async unpublishOwned(id, userId) {
        const existing = await this.prisma.tournament.findUnique({
            where: { id },
            select: { id: true, createdBy: true, publicationStatus: true },
        });
        if (!existing || existing.createdBy !== userId) {
            throw new TournamentError(404, 'Tournament not found.');
        }
        if (existing.publicationStatus !== PublicationStatus.PUBLISHED) {
            throw new TournamentError(409, 'Only published tournaments can be unpublished.');
        }

        const record = await this.prisma.tournament.update({
            where: { id },
            data: { publicationStatus: PublicationStatus.UNPUBLISHED },
            include: tournamentInclude,
        });
        return Tournament.fromRecord(record);
    }

    async deleteOwned(id, userId) {
        const result = await this.prisma.tournament.deleteMany({ where: { id, createdBy: userId } });
        if (result.count !== 1) {
            throw new TournamentError(404, 'Tournament not found.');
        }
    }
}

module.exports = PrismaTournamentRepository;
