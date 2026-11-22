ALTER TABLE `tournaments`
    MODIFY `publication_status` ENUM('draft', 'published', 'unpublished') NOT NULL DEFAULT 'draft';
