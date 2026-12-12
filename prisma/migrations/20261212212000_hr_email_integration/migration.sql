ALTER TABLE `StaffEmploymentProfile` ADD COLUMN `email` VARCHAR(254) NULL;
CREATE TABLE `HrEmailConfig` (
  `id` VARCHAR(191) NOT NULL DEFAULT 'default',
  `clientId` VARCHAR(255) NULL,
  `clientSecretEncrypted` TEXT NULL,
  `clientSecretIv` VARCHAR(191) NULL,
  `clientSecretTag` VARCHAR(191) NULL,
  `senderEmail` VARCHAR(254) NULL,
  `refreshEncrypted` TEXT NULL,
  `refreshIv` VARCHAR(191) NULL,
  `refreshTag` VARCHAR(191) NULL,
  `leaveNotifications` BOOLEAN NOT NULL DEFAULT true,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `HrEmailLog` (
  `id` VARCHAR(191) NOT NULL,
  `eventKey` VARCHAR(191) NOT NULL,
  `eventType` VARCHAR(32) NOT NULL,
  `staffUserId` VARCHAR(191) NULL,
  `recipient` VARCHAR(254) NULL,
  `subject` VARCHAR(191) NOT NULL,
  `status` VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  `providerId` VARCHAR(191) NULL,
  `error` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `HrEmailLog_eventKey_key`(`eventKey`),
  INDEX `HrEmailLog_createdAt_idx`(`createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
