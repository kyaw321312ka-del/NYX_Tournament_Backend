const test = require('node:test');
const assert = require('node:assert/strict');
const createTournamentController = require('./TournamentController');

function createResponse() {
    const response = {
        headers: {},
        statusCode: null,
        body: null,
        set(name, value) {
            this.headers[name] = value;
            return this;
        },
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        },
    };

    return response;
}

test('public tournament listing returns the cache status in a response header', async () => {
    for (const cacheStatus of ['MISS', 'HIT']) {
        const controller = createTournamentController({
            listTournaments: {
                execute: async () => ({
                    items: [{ toJSON: () => ({ id: 'tournament-1' }) }],
                    pagination: { page: 1, pageSize: 20, total: 1, pageCount: 1 },
                    cacheStatus,
                }),
            },
        });
        const response = createResponse();

        await controller.list(
            { validatedQuery: { page: 1, pageSize: 20 }, auth: null },
            response,
            (error) => {
                throw error;
            },
        );

        assert.equal(response.statusCode, 200);
        assert.equal(response.headers['X-Cache-Status'], cacheStatus);
        assert.deepEqual(response.body.data, [{ id: 'tournament-1' }]);
        assert.equal(Object.hasOwn(response.body.data[0], 'cacheStatus'), false);
    }
});

test('admin tournament listing remains without a cache status header', async () => {
    const controller = createTournamentController({
        listTournaments: {
            executeAdmin: async () => ({
                items: [{ toJSON: () => ({ id: 'tournament-1' }) }],
                pagination: { page: 1, pageSize: 20, total: 1, pageCount: 1 },
            }),
        },
    });
    const response = createResponse();

    await controller.listAdmin(
        { validatedQuery: { page: 1, pageSize: 20 } },
        response,
        (error) => {
            throw error;
        },
    );

    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['X-Cache-Status'], undefined);
});
