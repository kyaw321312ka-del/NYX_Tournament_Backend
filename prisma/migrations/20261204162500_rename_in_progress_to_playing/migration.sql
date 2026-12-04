ALTER TABLE `tournament_draw_matches`
    MODIFY COLUMN `status` ENUM('PENDING', 'IN_PROGRESS', 'PLAYING', 'BYE', 'EMPTY', 'COMPLETED')
    NOT NULL DEFAULT 'PENDING';

UPDATE `tournament_draw_matches`
SET `status` = 'PLAYING'
WHERE `status` = 'IN_PROGRESS';

ALTER TABLE `tournament_draw_matches`
    MODIFY COLUMN `status` ENUM('PENDING', 'PLAYING', 'BYE', 'EMPTY', 'COMPLETED')
    NOT NULL DEFAULT 'PENDING';
