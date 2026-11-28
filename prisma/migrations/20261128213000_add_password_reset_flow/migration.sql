ALTER TABLE `users`
    ADD COLUMN `auth_version` INTEGER NOT NULL DEFAULT 0;

CREATE TABLE `password_reset_requests` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `otp_hash` VARCHAR(64) NULL,
    `otp_expires_at` DATETIME(0) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `reset_token_hash` VARCHAR(64) NULL,
    `reset_token_expires_at` DATETIME(0) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,

    UNIQUE INDEX `password_reset_requests_user_id_key`(`user_id`),
    INDEX `password_reset_requests_otp_expires_at_idx`(`otp_expires_at`),
    INDEX `password_reset_requests_reset_token_expires_at_idx`(`reset_token_expires_at`),
    PRIMARY KEY (`id`),
    CONSTRAINT `password_reset_requests_user_id_fkey`
        FOREIGN KEY (`user_id`) REFERENCES `users`(`id`)
        ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
