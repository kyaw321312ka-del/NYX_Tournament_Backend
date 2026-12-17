const test = require('node:test');
const assert = require('node:assert/strict');
const PrismaTournamentPaymentRepository = require('./PrismaTournamentPaymentRepository');

function paymentRecord(overrides = {}) {
    return {
        id: 11,
        registrationId: 7,
        paymentMethodId: 4,
        paymentMethodName: 'K Pay',
        accountName: 'NYX Tournament',
        accountNumber: '09XXXXXXXXX',
        amount: '50000.00',
        currency: 'MMK',
        proofImageUrl: 'd2b79856-68d9-4c24-8e74-2cc993d5ec6f.png',
        transactionReference: 'TX-123',
        status: 'submitted',
        verifiedBy: null,
        verifiedAt: null,
        rejectionReason: null,
        createdAt: new Date('2026-11-09T00:00:00Z'),
        updatedAt: new Date('2026-11-09T00:00:00Z'),
        registration: {
            id: 7,
            registeredBy: 5,
            registeredAt: new Date('2026-11-08T00:00:00Z'),
            status: { name: 'pending' },
            category: {
                id: 3,
                eventCategory: {
                    categoryCode: 'MS',
                    name: "Men's Singles",
                    pairingType: 'singles',
                },
                ageGroup: { id: 2, name: 'Under 13', age: 13 },
                entryFee: '50000.00',
                tournament: { id: 2, title: 'NYX Open' },
            },
            creator: { id: 5, name: 'Player', email: 'player@example.com' },
            members: [],
        },
        ...overrides,
    };
}

function createSubmitRepository({ registration, existing = null } = {}) {
    const calls = { create: [], registrationLock: false, methodLock: false };
    const transaction = {
        $queryRaw: async (strings) => {
            if (strings.join('').includes('payment_methods')) calls.methodLock = true;
            else calls.registrationLock = true;
            return [{ id: 7 }];
        },
        paymentMethod: {
            findUnique: async () => ({
                id: 4,
                paymentMethodName: 'K Pay',
                accountName: 'NYX Tournament',
                accountNumber: '09XXXXXXXXX',
                isActive: true,
            }),
        },
        tournamentRegistration: {
            findUnique: async () => registration ?? {
                registeredBy: 5,
                status: { name: 'pending' },
                category: { entryFee: '50000.00' },
            },
        },
        tournamentPayment: {
            findFirst: async ({ where }) => (
                existing && where.status.in.includes(existing.status) ? existing : null
            ),
            create: async (args) => {
                calls.create.push(args);
                return paymentRecord({
                    ...args.data,
                });
            },
        },
    };
    const repository = new PrismaTournamentPaymentRepository({
        $transaction: async (callback) => callback(transaction),
    });
    return { repository, calls };
}

test('snapshots category entry fee and creates a submitted payment', async () => {
    const { repository, calls } = createSubmitRepository();
    const payment = await repository.submit({
        userId: 5,
        registrationId: 7,
        paymentMethodId: 4,
        proofImageUrl: 'proof.png',
        transactionReference: 'TX-123',
    });

    assert.equal(payment.status, 'submitted');
    assert.equal(payment.toJSON().amount, '50000.00');
    assert.equal(payment.toJSON().proofImageUrl, '/api/admin/payments/11/proof');
    assert.equal(payment.toJSON().paymentMethodName, 'K Pay');
    assert.equal(payment.toJSON().accountName, 'NYX Tournament');
    assert.equal(payment.toJSON().registration.category.ageGroup.name, 'Under 13');
    assert.equal(calls.registrationLock, true);
    assert.equal(calls.methodLock, true);
    assert.equal(calls.create[0].data.amount, '50000.00');
    assert.equal(calls.create[0].data.paymentMethodId, 4);
    assert.equal(calls.create[0].data.accountNumber, '09XXXXXXXXX');
});

test('creates a new singles registration, its notification, and payment in one serializable transaction', async () => {
    const calls = {
        registration: null,
        payment: null,
        notification: null,
        isolationLevel: null,
        playerQuery: null,
    };
    const registration = {
        id: 20,
        registeredBy: 5,
        registeredAt: new Date('2026-11-08T00:00:00Z'),
        status: { name: 'pending' },
        category: {
            id: 3,
            eventCategory: {
                categoryCode: 'MS',
                name: "Men's Singles",
                pairingType: 'singles',
            },
            entryFee: '50000.00',
            tournament: { id: 2, title: 'NYX Open' },
        },
        creator: { id: 5, name: 'Player', email: 'player@example.com' },
        members: [],
    };
    const transaction = {
        $queryRaw: async () => [{ id: 1 }],
        tournamentCategory: {
            findUnique: async () => ({
                id: 3,
                entryStatus: 'open',
                ageGroup: null,
                eventCategory: {
                    categoryCode: 'MS',
                    name: "Men's Singles",
                    pairingType: 'singles',
                },
                tournament: {
                    id: 2,
                    title: 'NYX Open',
                    createdBy: 99,
                    publicationStatus: 'published',
                },
            }),
        },
        user: {
            findUnique: async (args) => {
                calls.playerQuery = args;
                return {
                    id: 5,
                    name: 'Player',
                    emailVerifiedAt: new Date(),
                    profile: { gender: 'male', birthday: null },
                    identityDocuments: { verificationStatus: 'approved' },
                };
            },
        },
        tournamentRegistration: {
            findFirst: async () => null,
            findUnique: async () => ({
                registeredBy: 5,
                status: { name: 'pending' },
                category: { entryFee: '50000.00' },
            }),
            create: async (args) => {
                calls.registration = args;
                return { id: 20 };
            },
        },
        tournamentRegistrationStatus: {
            upsert: async () => ({ id: 1 }),
        },
        paymentMethod: {
            findUnique: async () => ({
                id: 4,
                paymentMethodName: 'K Pay',
                accountName: 'NYX Tournament',
                accountNumber: '09XXXXXXXXX',
                isActive: true,
            }),
        },
        tournamentPayment: {
            findFirst: async () => null,
            create: async (args) => {
                calls.payment = args;
                return paymentRecord({
                    ...args.data,
                    registrationId: 20,
                    registration,
                });
            },
        },
    };
    const prisma = {
        $transaction: async (callback, options) => {
            calls.isolationLevel = options.isolationLevel;
            return callback(transaction);
        },
    };
    const notificationService = {
        create: async (tx, notification) => {
            assert.equal(tx, transaction);
            calls.notification = notification;
        },
    };
    const repository = new PrismaTournamentPaymentRepository(prisma, notificationService);

    const payment = await repository.submitForNewSinglesRegistration({
        userId: 5,
        tournamentCategoryId: 3,
        paymentMethodId: 4,
        proofImageUrl: 'proof.png',
        transactionReference: 'TX-123',
    });

    assert.equal(payment.registrationId, 20);
    assert.equal(calls.registration.data.members.create[0].userId, 5);
    assert.equal(calls.payment.data.registrationId, 20);
    assert.equal(calls.notification.relatedEntityId, 20);
    assert.equal(calls.isolationLevel, 'Serializable');
    assert.deepEqual(calls.playerQuery.select.identityDocuments, {
        select: { verificationStatus: true },
    });
});

test('allows players to read only payment proofs from their own registrations', async (t) => {
    await t.test('returns the proof filename for the registration creator', async () => {
        let query;
        const repository = new PrismaTournamentPaymentRepository({
            tournamentPayment: {
                findFirst: async (args) => {
                    query = args;
                    return { proofImageUrl: 'proof.png' };
                },
            },
        });

        const filename = await repository.findMyProofFilename(5, 11);

        assert.equal(filename, 'proof.png');
        assert.deepEqual(query, {
            where: {
                id: 11,
                registration: { registeredBy: 5 },
            },
            select: { proofImageUrl: true },
        });
    });

    await t.test('returns not found when the payment does not belong to the player', async () => {
        const repository = new PrismaTournamentPaymentRepository({
            tournamentPayment: {
                findFirst: async () => null,
            },
        });

        await assert.rejects(
            repository.findMyProofFilename(8, 11),
            { statusCode: 404 },
        );
    });
});

test('allows only the registration creator and prevents duplicate active payments', async (t) => {
    await t.test('rejects a non-creator', async () => {
        const { repository, calls } = createSubmitRepository({
            registration: {
                registeredBy: 8,
                status: { name: 'pending' },
                category: { entryFee: '50000.00' },
            },
        });
        await assert.rejects(
            repository.submit({ userId: 5, registrationId: 7, paymentMethodId: 4, proofImageUrl: 'proof.png' }),
            (error) => error.statusCode === 403,
        );
        assert.equal(calls.create.length, 0);
    });

    for (const status of ['submitted', 'paid']) {
        await t.test(`rejects another ${status} payment`, async () => {
            const { repository, calls } = createSubmitRepository({
                existing: { id: 10, status },
            });
            await assert.rejects(
                repository.submit({ userId: 5, registrationId: 7, paymentMethodId: 4, proofImageUrl: 'proof.png' }),
                (error) => error.statusCode === 409,
            );
            assert.equal(calls.create.length, 0);
        });
    }

    await t.test('allows a new submission after a rejected payment', async () => {
        const { repository, calls } = createSubmitRepository({
            existing: { id: 10, status: 'rejected' },
        });
        const payment = await repository.submit({
            userId: 5,
            registrationId: 7,
            paymentMethodId: 4,
            proofImageUrl: 'new-proof.png',
        });
        assert.equal(payment.status, 'submitted');
        assert.equal(calls.create.length, 1);
    });
});

test('rejects inactive payment methods before creating a payment', async () => {
    const calls = { create: [] };
    const repository = new PrismaTournamentPaymentRepository({
        $transaction: async (callback) => callback({
            $queryRaw: async () => [{ id: 7 }],
            tournamentRegistration: {
                findUnique: async () => ({
                    registeredBy: 5,
                    status: { name: 'pending' },
                    category: { entryFee: '50000.00' },
                }),
            },
            paymentMethod: {
                findUnique: async () => ({ id: 4, isActive: false }),
            },
            tournamentPayment: {
                findFirst: async () => null,
                create: async (args) => calls.create.push(args),
            },
        }),
    });

    await assert.rejects(
        repository.submit({
            userId: 5,
            registrationId: 7,
            paymentMethodId: 4,
            proofImageUrl: 'proof.png',
        }),
        (error) => error.statusCode === 409 && /inactive/.test(error.message),
    );
    assert.equal(calls.create.length, 0);
});

function createReviewRepository({ payment = paymentRecord(), previouslyPaid = null } = {}) {
    const calls = { registrationUpdate: [], paymentUpdate: [], notifications: [], locks: 0 };
    const transaction = {
        $queryRaw: async () => {
            calls.locks += 1;
            return [{ id: 7 }];
        },
        tournamentPayment: {
            findUnique: async ({ select }) => (select ? { registrationId: 7 } : payment),
            findFirst: async () => previouslyPaid,
            update: async (args) => {
                calls.paymentUpdate.push(args);
                return paymentRecord({
                    status: args.data.status,
                    verifiedBy: args.data.verifiedBy,
                    verifiedAt: args.data.verifiedAt,
                    rejectionReason: args.data.rejectionReason,
                });
            },
        },
        tournamentRegistrationStatus: {
            upsert: async () => ({ id: 4, name: 'confirmed' }),
        },
        tournamentRegistration: {
            update: async (args) => calls.registrationUpdate.push(args),
        },
    };
    const repository = new PrismaTournamentPaymentRepository({
        $transaction: async (callback) => callback(transaction),
    }, {
        create: async (_transaction, notification) => calls.notifications.push(notification),
    });
    return { repository, calls };
}

test('approval marks payment paid and registration confirmed in the same transaction', async () => {
    const { repository, calls } = createReviewRepository();
    const payment = await repository.review({
        adminId: 1,
        paymentId: 11,
        decision: 'approve',
    });

    assert.equal(payment.status, 'paid');
    assert.equal(calls.locks, 1);
    assert.deepEqual(calls.registrationUpdate, [{
        where: { id: 7 },
        data: { statusId: 4 },
    }]);
    assert.equal(calls.paymentUpdate[0].data.status, 'paid');
    assert.equal(calls.paymentUpdate[0].data.verifiedBy, 1);
    assert.deepEqual(calls.notifications, [{
        userId: 5,
        title: 'Payment approved',
        message: 'Your tournament registration payment has been approved and your registration is confirmed.',
        type: 'PAYMENT',
        relatedEntityType: 'TOURNAMENT_PAYMENT',
        relatedEntityId: 11,
    }]);
});

test('rejection records reason and reviewer without confirming registration', async () => {
    const { repository, calls } = createReviewRepository();
    const payment = await repository.review({
        adminId: 1,
        paymentId: 11,
        decision: 'reject',
        rejectionReason: 'Amount does not match.',
    });

    assert.equal(payment.status, 'rejected');
    assert.equal(payment.rejectionReason, 'Amount does not match.');
    assert.equal(calls.registrationUpdate.length, 0);
    assert.equal(calls.paymentUpdate[0].data.verifiedBy, 1);
    assert.equal(calls.notifications.length, 1);
    assert.equal(calls.notifications[0].title, 'Payment rejected');
    assert.match(calls.notifications[0].message, /Amount does not match/);
});

test('notifies all distinct registration participants in the payment transaction', async () => {
    const payment = paymentRecord({
        registration: {
            ...paymentRecord().registration,
            members: [{ userId: 5 }, { userId: 8 }],
        },
    });
    const { repository, calls } = createReviewRepository({ payment });

    await repository.review({ adminId: 1, paymentId: 11, decision: 'approve' });

    assert.deepEqual(calls.notifications.map(({ userId }) => userId), [5, 8]);
    assert.equal(calls.notifications.every(({ type, relatedEntityId }) => (
        type === 'PAYMENT' && relatedEntityId === 11
    )), true);
});

test('prevents a second payment from being approved for the same registration', async () => {
    const { repository, calls } = createReviewRepository({
        previouslyPaid: { id: 10 },
    });

    await assert.rejects(
        repository.review({ adminId: 1, paymentId: 11, decision: 'approve' }),
        (error) => error.statusCode === 409,
    );
    assert.equal(calls.paymentUpdate.length, 0);
    assert.equal(calls.registrationUpdate.length, 0);
});

test('lists all admin payment statuses with filtering and pagination', async () => {
    const calls = { counts: [], groupBy: null };
    const listedPayment = paymentRecord({
        registration: {
            ...paymentRecord().registration,
            creator: {
                id: 5,
                name: 'Player',
                email: 'player@example.com',
                profile: { clubName: 'Yangon Club' },
            },
            members: [{
                userId: 5,
                user: {
                    id: 5,
                    name: 'Player',
                    email: 'player@example.com',
                    profile: { clubName: 'Yangon Club' },
                },
            }],
        },
    });
    const prisma = {
        tournamentPayment: {
            findMany: async (args) => {
                calls.findMany = args;
                return [listedPayment];
            },
            count: async (args) => {
                calls.counts.push(args);
                if (!args.where.status) return 100;
                return {
                    submitted: 12,
                    paid: 8,
                    rejected: 80,
                }[args.where.status];
            },
            groupBy: async (args) => {
                calls.groupBy = args;
                return [
                    { currency: 'MMK', _sum: { amount: '125000.00' } },
                    { currency: 'USD', _sum: { amount: '25.00' } },
                ];
            },
        },
    };
    const repository = new PrismaTournamentPaymentRepository(prisma);

    const result = await repository.listAdmin({
        status: 'all',
        page: 2,
        pageSize: 10,
    });

    assert.deepEqual(calls.findMany.where, {});
    assert.deepEqual(calls.groupBy, {
        by: ['currency'],
        where: {},
        _sum: { amount: true },
    });
    assert.equal(calls.counts.length, 5);
    assert.deepEqual(calls.findMany.orderBy, { createdAt: 'desc' });
    assert.equal(calls.findMany.skip, 10);
    assert.equal(calls.findMany.take, 10);
    assert.deepEqual(
        calls.findMany.include.registration.include.members.include.user.select.profile,
        { select: { clubName: true } },
    );
    assert.equal(result.pagination.total, 100);
    assert.deepEqual(result.statusCounts, {
        submitted: 12,
        paid: 8,
        rejected: 80,
        all: 100,
    });
    assert.deepEqual(result.paymentTotals, [
        { currency: 'MMK', amount: '125000.00' },
        { currency: 'USD', amount: '25.00' },
    ]);
    assert.equal(result.items[0].toJSON().status, 'submitted');
    assert.equal(
        result.items[0].toJSON().registration.members[0].clubName,
        'Yangon Club',
    );
});
