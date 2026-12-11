const express = require('express');
const validate = require('../../../../shared/middleware/validateRequest');
const parsePaymentProof = require('../middleware/parsePaymentProof');
const createIdempotencyMiddleware = require('../../../../shared/idempotency/createIdempotencyMiddleware');
const createPlayerRateLimiter = require('../../../../shared/middleware/createPlayerRateLimiter');

function createPaymentRouter({ controller, schemas, authenticate, requireAdmin, requirePlayer }) {
    const router = express.Router();
    const requireIdempotencyKey = createIdempotencyMiddleware();
    const limitPaymentSubmissions = createPlayerRateLimiter();

    router.post(
        '/registrations/payments',
        authenticate,
        requirePlayer,
        limitPaymentSubmissions,
        parsePaymentProof,
        validate(schemas.submitNewRegistrationPaymentSchema),
        requireIdempotencyKey,
        controller.submitForNewRegistration,
    );
    router.post(
        '/registrations/:registrationId/payments',
        authenticate,
        requirePlayer,
        limitPaymentSubmissions,
        validate(schemas.registrationIdSchema, 'params'),
        parsePaymentProof,
        validate(schemas.submitPaymentSchema),
        requireIdempotencyKey,
        controller.submit,
    );
    router.get(
        '/payments/my',
        authenticate,
        requirePlayer,
        validate(schemas.listPaymentHistorySchema, 'query'),
        controller.listMine,
    );
    router.get(
        '/payments/:id/proof',
        authenticate,
        requirePlayer,
        validate(schemas.paymentIdSchema, 'params'),
        controller.getMyProof,
    );
    router.get(
        '/admin/payments',
        authenticate,
        requireAdmin,
        validate(schemas.listAdminPaymentsSchema, 'query'),
        controller.listAdmin,
    );
    router.get(
        '/admin/payments/pending',
        authenticate,
        requireAdmin,
        validate(schemas.listPaymentHistorySchema, 'query'),
        controller.listPending,
    );
    router.get(
        '/admin/payments/:id/proof',
        authenticate,
        requireAdmin,
        validate(schemas.paymentIdSchema, 'params'),
        controller.getProof,
    );
    router.patch(
        '/admin/payments/:id/verify',
        authenticate,
        requireAdmin,
        validate(schemas.paymentIdSchema, 'params'),
        requireIdempotencyKey,
        controller.verify,
    );
    router.patch(
        '/admin/payments/:id/reject',
        authenticate,
        requireAdmin,
        validate(schemas.paymentIdSchema, 'params'),
        validate(schemas.rejectPaymentSchema),
        requireIdempotencyKey,
        controller.reject,
    );

    return router;
}

module.exports = createPaymentRouter;
