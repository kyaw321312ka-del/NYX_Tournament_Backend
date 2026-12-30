require('dotenv').config();

const bcrypt = require('bcryptjs');
const prisma = require('../../src/shared/database/prisma');
const approveSeedUser = require('./approveSeedUser');

function validateEnvironment(env) {
    if (env.NODE_ENV === 'production') {
        throw new Error('Tournament test registrations cannot be seeded in production.');
    }
    if (env.SEED_TEST_DATA !== 'true') {
        throw new Error('Set SEED_TEST_DATA=true to explicitly enable test data seeding.');
    }

    const passwordBytes = env.TEST_USERS_PASSWORD
        ? Buffer.byteLength(env.TEST_USERS_PASSWORD, 'utf8')
        : 0;
    if (passwordBytes < 12 || passwordBytes > 72) {
        throw new Error('Set TEST_USERS_PASSWORD to a password between 12 and 72 bytes.');
    }

    const adminEmail = env.ADMIN_EMAIL?.trim().toLowerCase();
    if (!adminEmail) {
        throw new Error('Set ADMIN_EMAIL to an existing administrator account.');
    }

    return { adminEmail, password: env.TEST_USERS_PASSWORD };
}

function parseArguments(args) {
    const [tournamentIdValue, categoryIdsValue, playerCountValue] = args;
    const tournamentId = Number(tournamentIdValue);
    const categoryIds = categoryIdsValue?.split(',').map(Number);
    const playerCount = Number(playerCountValue);

    if (!Number.isInteger(tournamentId) || tournamentId < 1) {
        throw new Error('Usage: npm run seed:tournament-category-registrations -- <tournamentId> <categoryId,categoryId> <playersPerCategory>');
    }
    if (
        !categoryIds?.length
        || categoryIds.some((id) => !Number.isInteger(id) || id < 1)
        || new Set(categoryIds).size !== categoryIds.length
    ) {
        throw new Error('Provide one or more distinct positive category IDs separated by commas.');
    }
    if (!Number.isInteger(playerCount) || playerCount < 1 || playerCount > 32) {
        throw new Error('Players per category must be an integer from 1 to 32.');
    }

    return { tournamentId, categoryIds, playerCount };
}

function getCategoryGender(categoryCode) {
    if (categoryCode === 'MS') return 'male';
    if (categoryCode === 'WS') return 'female';
    throw new Error(`Category ${categoryCode} is not a supported singles category for this seeder.`);
}

function getBirthday(ageGroup) {
    if (!ageGroup) return new Date(Date.UTC(1995, 0, 1));
    return new Date(Date.UTC(new Date().getUTCFullYear() - ageGroup.age, 0, 1));
}

async function seedTournamentCategoryRegistrations(database, env, options) {
    const { adminEmail, password } = validateEnvironment(env);
    const { tournamentId, categoryIds, playerCount } = options;
    const admin = await database.user.findUnique({
        where: { email: adminEmail },
        select: { id: true, role: { select: { name: true } } },
    });
    if (!admin || admin.role?.name !== 'admin') {
        throw new Error('ADMIN_EMAIL must belong to an existing administrator account.');
    }

    const passwordHash = await bcrypt.hash(password, 12);
    return database.$transaction(async (transaction) => {
        const tournament = await transaction.tournament.findUnique({
            where: { id: tournamentId },
            select: { id: true, title: true, publicationStatus: true },
        });
        if (!tournament) {
            throw new Error(`Tournament ${tournamentId} was not found.`);
        }

        const categories = await transaction.tournamentCategory.findMany({
            where: {
                id: { in: categoryIds },
                tournamentId,
            },
            include: {
                eventCategory: { select: { categoryCode: true, pairingType: true } },
                ageGroup: { select: { age: true } },
                draws: { select: { id: true } },
            },
            orderBy: { id: 'asc' },
        });
        if (categories.length !== categoryIds.length) {
            throw new Error('Every category ID must belong to the specified tournament.');
        }
        for (const category of categories) {
            if (category.eventCategory.pairingType !== 'singles') {
                throw new Error(`Category ${category.id} is not a singles category.`);
            }
            if (category.draws.length) {
                throw new Error(`Category ${category.id} already has a draw; refusing to seed after draw creation.`);
            }
        }

        const userRole = await transaction.role.upsert({
            where: { name: 'user' },
            create: { name: 'user' },
            update: {},
        });
        const confirmedStatus = await transaction.tournamentRegistrationStatus.upsert({
            where: { name: 'confirmed' },
            create: { name: 'confirmed' },
            update: {},
        });

        await transaction.tournament.update({
            where: { id: tournamentId },
            data: { publicationStatus: 'published' },
        });
        const seeded = [];

        for (const category of categories) {
            const gender = getCategoryGender(category.eventCategory.categoryCode);
            for (let index = 1; index <= playerCount; index += 1) {
                const playerNumber = String(index).padStart(2, '0');
                const email = `nyx.seed.tournament.${tournamentId}.category.${category.id}.player.${playerNumber}@example.test`;
                let user = await transaction.user.findUnique({
                    where: { email },
                    select: {
                        id: true,
                        emailVerifiedAt: true,
                        role: { select: { name: true } },
                    },
                });
                if (user && user.role.name !== 'user') {
                    throw new Error(`Seed account ${email} is not a player account.`);
                }
                if (!user) {
                    user = await transaction.user.create({
                        data: {
                            roleId: userRole.id,
                            name: `NYX Seed ${category.eventCategory.categoryCode} Player ${playerNumber}`,
                            email,
                            passwordHash,
                            emailVerifiedAt: new Date(),
                        },
                        select: { id: true, emailVerifiedAt: true },
                    });
                }
                await transaction.user.update({
                    where: { id: user.id },
                    data: {
                        passwordHash,
                        emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
                    },
                });
                await approveSeedUser(transaction, user.id);

                await transaction.userProfile.upsert({
                    where: { userId: user.id },
                    create: {
                        userId: user.id,
                        gender,
                        birthday: getBirthday(category.ageGroup),
                        clubName: 'NYX Tournament Test Players',
                    },
                    update: {
                        gender,
                        birthday: getBirthday(category.ageGroup),
                        clubName: 'NYX Tournament Test Players',
                    },
                });
                await transaction.userCategory.upsert({
                    where: {
                        userId_categoryId: {
                            userId: user.id,
                            categoryId: category.categoryId,
                        },
                    },
                    create: { userId: user.id, categoryId: category.categoryId },
                    update: {},
                });

                let registration = await transaction.tournamentRegistration.findFirst({
                    where: {
                        tournamentCategoryId: category.id,
                        registeredBy: user.id,
                        members: { some: { userId: user.id } },
                    },
                    select: { id: true },
                });
                registration = registration
                    ? await transaction.tournamentRegistration.update({
                        where: { id: registration.id },
                        data: { statusId: confirmedStatus.id },
                        select: { id: true },
                    })
                    : await transaction.tournamentRegistration.create({
                        data: {
                            tournamentCategoryId: category.id,
                            registeredBy: user.id,
                            statusId: confirmedStatus.id,
                            members: { create: [{ userId: user.id }] },
                        },
                        select: { id: true },
                    });

                await transaction.tournamentRegistrationMember.upsert({
                    where: {
                        registrationId_userId: {
                            registrationId: registration.id,
                            userId: user.id,
                        },
                    },
                    create: {
                        registrationId: registration.id,
                        tournamentCategoryId: category.id,
                        userId: user.id,
                    },
                    update: {},
                });
                seeded.push({
                    categoryId: category.id,
                    categoryCode: category.eventCategory.categoryCode,
                    registrationId: registration.id,
                    playerId: user.id,
                    email,
                });
            }

            await transaction.tournamentCategory.update({
                where: { id: category.id },
                data: { entryStatus: 'open' },
            });
        }

        return {
            tournamentId,
            tournamentTitle: tournament.title,
            publicationStatus: 'published',
            playerCountPerCategory: playerCount,
            categories: categories.map((category) => ({
                id: category.id,
                code: category.eventCategory.categoryCode,
                entryStatus: 'open',
            })),
            registrations: seeded,
            testPasswordEnvironmentVariable: 'TEST_USERS_PASSWORD',
        };
    });
}

if (require.main === module) {
    let options;
    try {
        options = parseArguments(process.argv.slice(2));
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
    if (options) {
        seedTournamentCategoryRegistrations(prisma, process.env, options)
            .then((result) => {
                console.log('Tournament category test registrations are ready:', result);
            })
            .catch((error) => {
                console.error('Failed to seed tournament category registrations:', error.message);
                process.exitCode = 1;
            })
            .finally(async () => {
                await prisma.$disconnect();
            });
    } else {
        prisma.$disconnect();
    }
}

module.exports = {
    seedTournamentCategoryRegistrations,
    parseArguments,
    validateEnvironment,
};
