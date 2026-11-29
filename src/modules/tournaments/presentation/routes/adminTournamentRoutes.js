const express = require('express');
const validate = require('../middleware/validateTournamentRequest');

function createAdminTournamentRouter({ controller, schemas, authenticate, requireAdmin }) {
    const router = express.Router();

    router.get(
        '/',
        authenticate,
        requireAdmin,
        validate(schemas.listTournamentsSchema, 'query'),
        controller.listAdmin,
    );
    router.get(
        '/:id',
        authenticate,
        requireAdmin,
        validate(schemas.tournamentIdSchema, 'params'),
        controller.getAdmin,
    );

    return router;
}

module.exports = createAdminTournamentRouter;
