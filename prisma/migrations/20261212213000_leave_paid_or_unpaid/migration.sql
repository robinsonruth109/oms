-- Existing approved applications remain paid, preserving their original approval.
ALTER TABLE `StaffLeaveApplication` ADD COLUMN `paid` BOOLEAN NOT NULL DEFAULT true;
