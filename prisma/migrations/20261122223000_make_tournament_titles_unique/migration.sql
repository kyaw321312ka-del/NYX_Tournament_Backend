UPDATE `tournaments` AS tournament
JOIN (
    SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `title` ORDER BY `id`) AS `duplicate_rank`
    FROM `tournaments`
) AS duplicates ON duplicates.`id` = tournament.`id`
SET tournament.`title` = CONCAT(LEFT(tournament.`title`, 180), ' (Tournament ', tournament.`id`, ')')
WHERE duplicates.`duplicate_rank` > 1;

CREATE UNIQUE INDEX `tournaments_title_key` ON `tournaments`(`title`);
