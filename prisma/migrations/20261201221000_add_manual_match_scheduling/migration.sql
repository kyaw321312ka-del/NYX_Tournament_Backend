ALTER TABLE `tournament_draw_matches`
    ADD COLUMN `scheduled_at` DATETIME(0) NULL,
    ADD COLUMN `location` VARCHAR(255) NULL,
    ADD INDEX `tdm_schedule_location_idx`(`scheduled_at`, `location`);

CREATE TABLE `tournament_draw_match_schedule_history` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `match_id` INTEGER NOT NULL,
    `changed_by` INTEGER NOT NULL,
    `previous_scheduled_at` DATETIME(0) NULL,
    `previous_location` VARCHAR(255) NULL,
    `scheduled_at` DATETIME(0) NOT NULL,
    `location` VARCHAR(255) NOT NULL,
    `change_reason` VARCHAR(500) NULL,
    `changed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `tdmsh_match_changed_idx`(`match_id`, `changed_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `tournament_draw_match_schedule_history`
    ADD CONSTRAINT `tdmsh_match_id_fkey`
        FOREIGN KEY (`match_id`) REFERENCES `tournament_draw_matches`(`id`)
        ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT `tdmsh_changed_by_fkey`
        FOREIGN KEY (`changed_by`) REFERENCES `users`(`id`)
        ON DELETE RESTRICT ON UPDATE CASCADE;
