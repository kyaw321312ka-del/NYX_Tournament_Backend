const express = require('express');
const validate = require('../../../../shared/middleware/validateRequest');
const createIdempotencyMiddleware = require('../../../../shared/idempotency/createIdempotencyMiddleware');
const createPlayerRateLimiter = require('../../../../shared/middleware/createPlayerRateLimiter');

function createRegistrationRouter({ controller, schemas, authenticate, requirePlayer, optionalAuthenticate = (_req, _res, next) => next() }) {
    const router = express.Router();
    const requireIdempotencyKey = createIdempotencyMiddleware();
    const limitEnrollmentActions = createPlayerRateLimiter();

    router.get('/statuses', optionalAuthenticate, controller.listStatuses);
    router.get('/mine', authenticate, requirePlayer, validate(schemas.listMyRegistrationsSchema, 'query'), controller.listMine);
    router.post(
        '/:id/change-partner',
        authenticate,
        requirePlayer,
        limitEnrollmentActions,
        validate(schemas.registrationIdSchema, 'params'),
        controller.cancelRegistrationForPartnerChange,
    );
    router.post(
        '/partner-invitations',
        authenticate,
        requirePlayer,
        limitEnrollmentActions,
        validate(schemas.createPartnerInvitationSchema),
        controller.createPartnerInvitation,
    );
    router.get(
        '/partner-invitations/received',
        authenticate,
        requirePlayer,
        validate(schemas.listPartnerInvitationsSchema, 'query'),
        controller.listReceivedInvitations,
    );
    router.get(
        '/partner-invitations/sent',
        authenticate,
        requirePlayer,
        validate(schemas.listPartnerInvitationsSchema, 'query'),
        controller.listSentInvitations,
    );
    router.post(
        '/partner-invitations/:id/accept',
        authenticate,
        requirePlayer,
        validate(schemas.invitationIdSchema, 'params'),
        requireIdempotencyKey,
        controller.acceptPartnerInvitation,
    );
    router.post(
        '/partner-invitations/:id/decline',
        authenticate,
        requirePlayer,
        validate(schemas.invitationIdSchema, 'params'),
        controller.declinePartnerInvitation,
    );
    router.post(
        '/partner-invitations/:id/cancel',
        authenticate,
        requirePlayer,
        validate(schemas.invitationIdSchema, 'params'),
        controller.cancelPartnerInvitation,
    );
    router.post(
        '/',
        authenticate,
        requirePlayer,
        limitEnrollmentActions,
        validate(schemas.createRegistrationSchema),
        requireIdempotencyKey,
        controller.create,
    );

    return router;
}

module.exports = createRegistrationRouter;
