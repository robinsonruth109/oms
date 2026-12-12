CREATE TABLE `SalaryAttendanceReview` (
 `id` VARCHAR(191) NOT NULL, `userId` VARCHAR(191) NOT NULL, `dayDate` DATETIME(3) NOT NULL, `paid` BOOLEAN NOT NULL, `note` TEXT NOT NULL, `reviewedById` VARCHAR(191) NOT NULL, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL,
 UNIQUE INDEX `SalaryAttendanceReview_userId_dayDate_key` (`userId`,`dayDate`), INDEX `SalaryAttendanceReview_reviewedById_idx` (`reviewedById`), PRIMARY KEY (`id`),
 CONSTRAINT `SalaryAttendanceReview_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT `SalaryAttendanceReview_reviewedById_fkey` FOREIGN KEY (`reviewedById`) REFERENCES `User` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
