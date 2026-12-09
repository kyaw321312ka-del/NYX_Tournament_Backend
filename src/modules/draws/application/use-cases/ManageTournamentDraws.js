class ManageTournamentDraws {
    constructor({ drawRepository }) {
        this.drawRepository = drawRepository;
    }

    listEligibleRegistrations(categoryId) {
        return this.drawRepository.listEligibleRegistrations(categoryId);
    }

    listConfigurationOptions() {
        return this.drawRepository.listConfigurationOptions();
    }

    getDrawConfiguration(categoryId) {
        return this.drawRepository.getDrawConfiguration(categoryId);
    }

    listDrawConfigurations() {
        return this.drawRepository.listDrawConfigurations();
    }

    createDraft(categoryId, configuration) {
        return this.drawRepository.createDraft(categoryId, configuration);
    }

    getLatestDraw(categoryId) {
        return this.drawRepository.getLatestDraw(categoryId);
    }

    getDraw(categoryId, drawId) {
        return this.drawRepository.getDraw(categoryId, drawId);
    }

    getPublishedDraw(categoryId) {
        return this.drawRepository.getPublishedDraw(categoryId);
    }

    assignPositions(drawId, assignments) {
        return this.drawRepository.assignPositions(drawId, assignments);
    }

    publish(drawId) {
        return this.drawRepository.publish(drawId);
    }

    recordMatchResult(drawId, matchId, games) {
        return this.drawRepository.recordMatchResult(drawId, matchId, games);
    }

    startMatch(drawId, matchId) {
        return this.drawRepository.startMatch(drawId, matchId);
    }

    scheduleMatch(drawId, matchId, adminId, schedule, reschedule) {
        return this.drawRepository.scheduleMatch(
            drawId,
            matchId,
            adminId,
            schedule,
            reschedule,
        );
    }

    getMatchScheduleHistory(drawId, matchId) {
        return this.drawRepository.getMatchScheduleHistory(drawId, matchId);
    }

    finalizeResults(drawId) {
        return this.drawRepository.finalizeResults(drawId);
    }

    listRankingPointAwards(categoryId) {
        return this.drawRepository.listRankingPointAwards(categoryId);
    }

    getCategoryLeaderboard(categoryId) {
        return this.drawRepository.getCategoryLeaderboard(categoryId);
    }

    getOverallLeaderboard() {
        return this.drawRepository.getOverallLeaderboard();
    }
}

module.exports = ManageTournamentDraws;
