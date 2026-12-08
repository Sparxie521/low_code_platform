-- 本迁移把旧的三条迁移补齐到当前 Schema（新增锁、版本、幂等、转交代理、审计）。
-- 旧库曾用 prisma db push 补过部分列，因此本地开发库请使用 scripts/apply-local-schema.sql，
-- 新环境（Docker 空库）直接执行本迁移即可。

-- FlowInstance：旧迁移里的 formData 即当前的 formSnapshot
ALTER TABLE `FlowInstance` CHANGE COLUMN `formData` `formSnapshot` JSON NOT NULL;

ALTER TABLE `FlowInstance`
    ADD COLUMN `flowVersion` INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN `flowVersionId` INTEGER NULL,
    ADD COLUMN `formVersionId` INTEGER NULL,
    ADD COLUMN `appKey` VARCHAR(191) NULL,
    ADD COLUMN `flowSnapshot` JSON NULL,
    ADD COLUMN `ccRecords` JSON NULL,
    ADD COLUMN `nodeBatches` JSON NULL,
    ADD COLUMN `closedBatches` JSON NULL,
    ADD COLUMN `clientMutationId` VARCHAR(191) NULL,
    ADD COLUMN `startedBy` VARCHAR(191) NULL,
    ADD COLUMN `archivedAt` DATETIME(3) NULL;

UPDATE `FlowInstance`
SET `flowSnapshot` = JSON_OBJECT(),
    `ccRecords` = JSON_ARRAY(),
    `nodeBatches` = JSON_OBJECT(),
    `closedBatches` = JSON_OBJECT()
WHERE `flowSnapshot` IS NULL;

ALTER TABLE `FlowInstance`
    MODIFY `flowSnapshot` JSON NOT NULL,
    MODIFY `ccRecords` JSON NOT NULL,
    MODIFY `nodeBatches` JSON NOT NULL,
    MODIFY `closedBatches` JSON NOT NULL;

-- Task：会签批次与转交前归属
ALTER TABLE `Task`
    ADD COLUMN `originAssignee` VARCHAR(191) NULL,
    ADD COLUMN `batch` INTEGER NOT NULL DEFAULT 1;

-- FormDefinition / FlowDefinition：归属人
ALTER TABLE `FormDefinition` ADD COLUMN `createdBy` VARCHAR(191) NULL;
ALTER TABLE `FlowDefinition` ADD COLUMN `createdBy` VARCHAR(191) NULL;

-- User：部门与状态
ALTER TABLE `User`
    ADD COLUMN `departmentId` INTEGER NULL,
    ADD COLUMN `status` VARCHAR(191) NOT NULL DEFAULT 'ACTIVE';

-- CreateTable
CREATE TABLE `Department` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(191) NOT NULL,
    `code` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `Department_name_key`(`name`),
    UNIQUE INDEX `Department_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `EditLock` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `objectType` VARCHAR(191) NOT NULL,
    `objectId` INTEGER NOT NULL,
    `ownerId` VARCHAR(191) NOT NULL,
    `token` VARCHAR(191) NOT NULL,
    `sessionId` VARCHAR(191) NULL,
    `leaseExpireAt` DATETIME(3) NOT NULL,
    `acquiredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `EditLock_leaseExpireAt_idx`(`leaseExpireAt`),
    UNIQUE INDEX `EditLock_objectType_objectId_key`(`objectType`, `objectId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `AuditLog` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `actorId` VARCHAR(191) NOT NULL,
    `action` VARCHAR(191) NOT NULL,
    `objectType` VARCHAR(191) NOT NULL,
    `objectId` VARCHAR(191) NOT NULL,
    `detail` JSON NULL,
    `requestId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AuditLog_objectType_objectId_idx`(`objectType`, `objectId`),
    INDEX `AuditLog_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `FormVersion` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `formId` INTEGER NOT NULL,
    `version` INTEGER NOT NULL,
    `dslJson` JSON NOT NULL,
    `checksum` VARCHAR(191) NOT NULL,
    `createdBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `FormVersion_formId_version_key`(`formId`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `FlowVersion` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `flowId` INTEGER NOT NULL,
    `version` INTEGER NOT NULL,
    `dslJson` JSON NOT NULL,
    `checksum` VARCHAR(191) NOT NULL,
    `createdBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `FlowVersion_flowId_version_key`(`flowId`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `PublishedVersion` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `appKey` VARCHAR(191) NOT NULL,
    `version` INTEGER NOT NULL,
    `formId` INTEGER NOT NULL,
    `flowId` INTEGER NOT NULL,
    `formVersion` INTEGER NOT NULL DEFAULT 1,
    `flowVersion` INTEGER NOT NULL DEFAULT 1,
    `formSnapshot` JSON NOT NULL,
    `flowSnapshot` JSON NOT NULL,
    `checksum` VARCHAR(191) NOT NULL,
    `clientMutationId` VARCHAR(191) NULL,
    `publishedBy` VARCHAR(191) NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'PUBLISHED',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `PublishedVersion_clientMutationId_key`(`clientMutationId`),
    INDEX `PublishedVersion_appKey_createdAt_idx`(`appKey`, `createdAt`),
    UNIQUE INDEX `PublishedVersion_appKey_version_key`(`appKey`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `AppPointer` (
    `appKey` VARCHAR(191) NOT NULL,
    `publishedVersionId` INTEGER NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`appKey`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `IdempotencyRecord` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `key` VARCHAR(191) NOT NULL,
    `scope` VARCHAR(191) NOT NULL,
    `requestHash` VARCHAR(191) NOT NULL,
    `response` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `IdempotencyRecord_key_key`(`key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `TransferRequest` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `taskId` INTEGER NOT NULL,
    `fromUser` VARCHAR(191) NOT NULL,
    `toUser` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `reason` VARCHAR(191) NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `respondedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `TransferRequest_taskId_status_idx`(`taskId`, `status`),
    INDEX `TransferRequest_toUser_status_idx`(`toUser`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Delegation` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `principalId` VARCHAR(191) NOT NULL,
    `agentId` VARCHAR(191) NOT NULL,
    `scope` VARCHAR(191) NOT NULL DEFAULT 'ALL',
    `startAt` DATETIME(3) NOT NULL,
    `endAt` DATETIME(3) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'ACTIVE',
    `createdBy` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Delegation_principalId_status_idx`(`principalId`, `status`),
    INDEX `Delegation_agentId_status_idx`(`agentId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `FlowInstance_clientMutationId_key` ON `FlowInstance`(`clientMutationId`);
CREATE INDEX `FlowInstance_flowDefId_idx` ON `FlowInstance`(`flowDefId`);
CREATE INDEX `FlowInstance_createdAt_idx` ON `FlowInstance`(`createdAt`);
CREATE INDEX `Task_instanceId_idx` ON `Task`(`instanceId`);
CREATE INDEX `Task_assignee_status_idx` ON `Task`(`assignee`, `status`);
CREATE INDEX `User_departmentId_idx` ON `User`(`departmentId`);

-- AddForeignKey
ALTER TABLE `User` ADD CONSTRAINT `User_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `Department`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
