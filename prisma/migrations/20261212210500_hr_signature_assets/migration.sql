CREATE TABLE `HrSignatureAsset` (
  `id` VARCHAR(191) NOT NULL,
  `scope` VARCHAR(191) NOT NULL,
  `role` VARCHAR(16) NOT NULL,
  `signerName` VARCHAR(191) NOT NULL,
  `objectKey` VARCHAR(255) NOT NULL,
  `version` VARCHAR(36) NOT NULL,
  `uploadedByUserId` VARCHAR(191) NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `HrSignatureAsset_scope_role_key`(`scope`,`role`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `HrSignatureIssue` (
  `id` VARCHAR(191) NOT NULL,
  `staffUserId` VARCHAR(191) NOT NULL,
  `packetType` VARCHAR(16) NOT NULL,
  `signaturesJson` TEXT NOT NULL,
  `consentReference` TEXT NOT NULL,
  `pdfSha256` VARCHAR(64) NOT NULL,
  `issuedByUserId` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `HrSignatureIssue_staffUserId_createdAt_idx`(`staffUserId`,`createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
