-- Snapshot the existing attribution for completed CSV mappings only.
-- New and incomplete mappings default to OMS (NULL).
ALTER TABLE `AdsCostItem`
  ADD COLUMN `mainMerchantId` VARCHAR(191) NULL,
  ADD INDEX `AdsCostItem_mainMerchantId_idx`(`mainMerchantId`),
  ADD CONSTRAINT `AdsCostItem_mainMerchantId_fkey` FOREIGN KEY (`mainMerchantId`) REFERENCES `Merchant`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

UPDATE `AdsCostItem` AS item
JOIN `ProductParent` AS parent ON parent.id = item.productParentId
SET item.mainMerchantId = parent.merchantId
WHERE parent.merchantId IS NOT NULL
  AND (item.sourceId IS NOT NULL OR EXISTS (
    SELECT 1 FROM `AdsCostItemSource` AS src WHERE src.itemId = item.id
  ));
