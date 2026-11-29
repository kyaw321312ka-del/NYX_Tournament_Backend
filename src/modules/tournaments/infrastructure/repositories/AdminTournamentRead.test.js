const test = require('node:test');
const assert = require('node:assert/strict');
const PrismaTournamentRepository = require('./PrismaTournamentRepository');
const GetTournament = require('../../application/use-cases/GetTournament');

test('lists all publication statuses for admin requests with pagination', async () => {
    let listArgs;
    let countArgs;
    const records = [
        { id: 1, title: 'Draft', publicationStatus: 'draft' },
        { id: 2, title: 'Hidden', publicationStatus: 'unpublished' },
        { id: 3, title: 'Public', publicationStatus: 'published' },
    ];
    const repository = new PrismaTournamentRepository({
        $transaction: async (queries) => Promise.all(queries),
        tournament: {
            findMany: async (args) => {
                listArgs = args;
                return records;
            },
            count: async (args) => {
                countArgs = args;
                return records.length;
            },
        },
    });

    const result = await repository.listAll({ page: 2, pageSize: 10 });

    assert.equal('where' in listArgs, false);
    assert.deepEqual(countArgs, undefined);
    assert.deepEqual(result.items.map(({ publicationStatus }) => publicationStatus), [
        'draft',
        'unpublished',
        'published',
    ]);
    assert.deepEqual(result.pagination, { page: 2, pageSize: 10, total: 3, pageCount: 1 });
});

test('admin detail lookup returns unpublished tournaments without owner filtering', async () => {
    const unpublished = { id: 4, createdBy: 22, title: 'Private draft', publicationStatus: 'unpublished' };
    const useCase = new GetTournament({
        tournamentRepository: { findById: async () => unpublished },
    });

    assert.equal(await useCase.executeAdmin(4), unpublished);
});
