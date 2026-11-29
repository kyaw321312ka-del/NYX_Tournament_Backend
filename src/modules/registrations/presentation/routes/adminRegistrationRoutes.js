const express = require('express');
const validate = require('../../../../shared/middleware/validateRequest');

function createAdminRegistrationRouter({ controller, schemas, authenticate, requireAdmin }) {
    const router = express.Router();

    router.get(
        '/:categoryId/partner-invitations',
        authenticate,
        requireAdmin,
        validate(schemas.tournamentCategoryIdSchema, 'params'),
        validate(schemas.listPartnerInvitationsSchema, 'query'),
        controller.listCategoryPartnerInvitations,
    );

    return router;
}

module.exports = createAdminRegistrationRouter;
