-- Multiple distinct reports for a day/account; identical daily contents remain idempotent.
ALTER TABLE `AdsCostUpload`
  DROP INDEX `AdsCostUpload_uploadDate_scopeKey_key`,
  ADD UNIQUE INDEX `AdsCostUpload_uploadDate_scopeKey_contentHash_key`(`uploadDate`, `scopeKey`, `contentHash`);

ALTER TABLE `AdsCostItem`
  ADD COLUMN `reportGroupId` VARCHAR(191) NULL,
  ADD COLUMN `partialMerchantId` VARCHAR(191) NULL,
  ADD COLUMN `partialAmountUsd` DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD INDEX `AdsCostItem_reportGroupId_idx`(`reportGroupId`),
  ADD INDEX `AdsCostItem_partialMerchantId_idx`(`partialMerchantId`),
  ADD CONSTRAINT `AdsCostItem_reportGroupId_fkey` FOREIGN KEY (`reportGroupId`) REFERENCES `MetaCampaignReportGroup`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `AdsCostItem_partialMerchantId_fkey` FOREIGN KEY (`partialMerchantId`) REFERENCES `Merchant`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE `AdsCostItemSource` (
  `itemId` VARCHAR(191) NOT NULL,
  `sourceId` VARCHAR(191) NOT NULL,
  INDEX `AdsCostItemSource_sourceId_idx`(`sourceId`),
  PRIMARY KEY (`itemId`, `sourceId`),
  CONSTRAINT `AdsCostItemSource_itemId_fkey` FOREIGN KEY (`itemId`) REFERENCES `AdsCostItem`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `AdsCostItemSource_sourceId_fkey` FOREIGN KEY (`sourceId`) REFERENCES `OrderSource`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
