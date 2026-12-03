class ListAdminRegistrations {
    constructor({ registrationRepository }) {
        this.registrationRepository = registrationRepository;
    }

    async execute(query = {}) {
        return this.registrationRepository.listAdmin({
            status: query.status ?? 'all',
            page: query.page ?? 1,
            pageSize: query.pageSize ?? 20,
        });
    }
}

module.exports = ListAdminRegistrations;
