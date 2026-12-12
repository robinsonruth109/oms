-- Existing staff retain their historical probation settings.
ALTER TABLE `StaffEmploymentProfile` ADD COLUMN `probationRequired` BOOLEAN NOT NULL DEFAULT true;
