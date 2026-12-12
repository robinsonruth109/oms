-- Preserve legacy logos until a successful object storage upload.
ALTER TABLE `DocumentBranding` ADD COLUMN `logoObjectKey` VARCHAR(255) NULL;
