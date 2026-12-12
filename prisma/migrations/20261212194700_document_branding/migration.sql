CREATE TABLE `DocumentBranding` (
  `id` VARCHAR(191) NOT NULL DEFAULT 'default',
  `logoData` LONGTEXT NULL,
  `useLogo` BOOLEAN NOT NULL DEFAULT true,
  `watermarkEnabled` BOOLEAN NOT NULL DEFAULT true,
  `watermarkType` VARCHAR(10) NOT NULL DEFAULT 'MIXED',
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
