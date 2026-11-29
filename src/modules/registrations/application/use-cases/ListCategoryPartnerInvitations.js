class ListCategoryPartnerInvitations {
    constructor({ registrationRepository }) {
        this.registrationRepository = registrationRepository;
    }

    execute(categoryId, query = {}) {
        return this.registrationRepository.listCategoryPartnerInvitations(categoryId, query);
    }
}

module.exports = ListCategoryPartnerInvitations;
