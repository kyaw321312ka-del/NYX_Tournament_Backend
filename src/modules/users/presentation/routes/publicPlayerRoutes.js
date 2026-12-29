const express = require('express');
const validateRequest = require('../../../../shared/middleware/validateRequest');
const UserController = require('../controllers/UserController');
const userSchemas = require('../validators/userSchemas');

function createPublicPlayerRouter({ listPublicPlayers }) {
    const router = express.Router();

    router.get(
        '/verified',
        validateRequest(userSchemas.listPublicPlayersSchema, 'query'),
        UserController.createListPublicPlayersController(listPublicPlayers),
    );

    return router;
}

module.exports = createPublicPlayerRouter;
