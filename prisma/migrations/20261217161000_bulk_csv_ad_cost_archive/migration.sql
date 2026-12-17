-- Preserve all existing uploaded files and mappings; only allow new unmapped rows.
ALTER TABLE `AdsCostUpload`
  ADD COLUMN `scopeKey` VARCHAR(191) NULL,
  ADD COLUMN `contentHash` CHAR(64) NULL,
  ADD UNIQUE INDEX `AdsCostUpload_uploadDate_scopeKey_key`(`uploadDate`, `scopeKey`);

ALTER TABLE `AdsCostItem`
  DROP FOREIGN KEY `AdsCostItem_productParentId_fkey`,
  DROP FOREIGN KEY `AdsCostItem_sourceId_fkey`,
  MODIFY `productParentId` VARCHAR(191) NULL,
  MODIFY `sourceId` VARCHAR(191) NULL;

ALTER TABLE `AdsCostItem`
  ADD CONSTRAINT `AdsCostItem_productParentId_fkey` FOREIGN KEY (`productParentId`) REFERENCES `ProductParent`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT `AdsCostItem_sourceId_fkey` FOREIGN KEY (`sourceId`) REFERENCES `OrderSource`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
