CREATE TABLE `Role` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  UNIQUE INDEX `Role_code_key` (`code`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO `Role` (`code`, `name`)
VALUES ('user', '普通用户'), ('approver', '审批人'), ('admin', '系统管理员');
INSERT INTO `Role` (`code`, `name`)
SELECT DISTINCT `role`, `role` FROM `User` WHERE `role` NOT IN ('user', 'approver', 'admin');

CREATE INDEX `User_role_idx` ON `User` (`role`);
ALTER TABLE `User` ADD CONSTRAINT `User_role_fkey`
  FOREIGN KEY (`role`) REFERENCES `Role` (`code`) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE `AssigneeSource` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `userId` INTEGER NOT NULL,
  UNIQUE INDEX `AssigneeSource_code_key` (`code`),
  INDEX `AssigneeSource_userId_idx` (`userId`),
  PRIMARY KEY (`id`),
  CONSTRAINT `AssigneeSource_userId_fkey`
    FOREIGN KEY (`userId`) REFERENCES `User` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
