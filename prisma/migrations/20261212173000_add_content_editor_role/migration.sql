-- Add Content Editor without changing existing roles.
ALTER TABLE `User`
  MODIFY `role` ENUM('ADMIN', 'MANAGER', 'MERCHANT', 'AGENT', 'NOTE_AGENT', 'PACKAGING_AGENT', 'CLEANING_STAFF', 'CONTENT_EDITOR') NOT NULL;
