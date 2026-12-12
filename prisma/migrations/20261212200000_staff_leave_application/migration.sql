CREATE TABLE `StaffLeaveApplication` (
 `id` VARCHAR(191) NOT NULL,
 `userId` VARCHAR(191) NOT NULL,
 `startDate` DATETIME(3) NOT NULL,
 `endDate` DATETIME(3) NOT NULL,
 `purpose` TEXT NOT NULL,
 `status` ENUM('PENDING','APPROVED','REJECTED','CANCELLED') NOT NULL DEFAULT 'PENDING',
 `reviewNote` TEXT NULL,
 `reviewedById` VARCHAR(191) NULL,
 `reviewedAt` DATETIME(3) NULL,
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 `updatedAt` DATETIME(3) NOT NULL,
 INDEX `StaffLeaveApplication_userId_status_startDate_endDate_idx` (`userId`,`status`,`startDate`,`endDate`),
 INDEX `StaffLeaveApplication_status_createdAt_idx` (`status`,`createdAt`),
 INDEX `StaffLeaveApplication_reviewedById_idx` (`reviewedById`),
 PRIMARY KEY (`id`),
 CONSTRAINT `StaffLeaveApplication_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT `StaffLeaveApplication_reviewedById_fkey` FOREIGN KEY (`reviewedById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
