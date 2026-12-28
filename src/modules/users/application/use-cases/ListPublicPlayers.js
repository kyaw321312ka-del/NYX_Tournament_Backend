class ListPublicPlayers {
    constructor({ userRepository }) {
        this.userRepository = userRepository;
    }

    async execute(pagination) {
        return this.userRepository.listPublicPlayers(pagination);
    }
}

module.exports = ListPublicPlayers;
