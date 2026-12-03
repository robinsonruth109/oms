CREATE TABLE `SocialInboxConfig` (
 `id` VARCHAR(191) NOT NULL, `appSecret` TEXT NOT NULL, `verifyTokenHash` VARCHAR(191) NOT NULL, `updatedAt` DATETIME(3) NOT NULL, PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `SocialInboxChannel` (
 `id` VARCHAR(191) NOT NULL, `platform` VARCHAR(191) NOT NULL, `externalId` VARCHAR(191) NOT NULL, `name` VARCHAR(191) NOT NULL, `pageId` VARCHAR(191) NOT NULL, `sourceId` VARCHAR(191) NOT NULL, `tokenEncrypted` TEXT NOT NULL, `tokenIv` VARCHAR(191) NOT NULL, `tokenTag` VARCHAR(191) NOT NULL, `enabled` BOOLEAN NOT NULL DEFAULT true, `lastWebhookAt` DATETIME(3) NULL, `subscribedAt` DATETIME(3) NULL, `updatedAt` DATETIME(3) NOT NULL,
 UNIQUE INDEX `SocialInboxChannel_platform_externalId_key` (`platform`,`externalId`), INDEX `SocialInboxChannel_enabled_idx` (`enabled`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `SocialInboxConversation` (
 `id` VARCHAR(191) NOT NULL, `channelId` VARCHAR(191) NOT NULL, `kind` VARCHAR(191) NOT NULL, `externalId` VARCHAR(191) NOT NULL, `name` VARCHAR(191) NOT NULL, `phone` VARCHAR(191) NULL, `address` TEXT NULL, `status` VARCHAR(191) NOT NULL DEFAULT 'OPEN', `unread` BOOLEAN NOT NULL DEFAULT true, `lastInboundAt` DATETIME(3) NULL, `lastActivity` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `preview` TEXT NOT NULL,
 UNIQUE INDEX `SocialInboxConversation_channelId_kind_externalId_key` (`channelId`,`kind`,`externalId`), INDEX `SocialInboxConversation_channelId_lastActivity_idx` (`channelId`,`lastActivity`), PRIMARY KEY (`id`),
 CONSTRAINT `SocialInboxConversation_channelId_fkey` FOREIGN KEY (`channelId`) REFERENCES `SocialInboxChannel`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `SocialInboxMessage` (
 `id` VARCHAR(191) NOT NULL, `conversationId` VARCHAR(191) NOT NULL, `externalId` VARCHAR(191) NULL, `dedupeKey` VARCHAR(191) NOT NULL, `direction` VARCHAR(191) NOT NULL, `text` TEXT NOT NULL, `media` JSON NULL, `actor` VARCHAR(191) NULL, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE INDEX `SocialInboxMessage_dedupeKey_key` (`dedupeKey`), INDEX `SocialInboxMessage_conversationId_createdAt_idx` (`conversationId`,`createdAt`), PRIMARY KEY (`id`),
 CONSTRAINT `SocialInboxMessage_conversationId_fkey` FOREIGN KEY (`conversationId`) REFERENCES `SocialInboxConversation`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
