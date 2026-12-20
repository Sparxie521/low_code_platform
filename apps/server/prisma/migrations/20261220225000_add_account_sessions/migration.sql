CREATE TABLE `AccountCredential` (
  `userId` INTEGER NOT NULL,
  `passwordHash` VARCHAR(128) NOT NULL,
  PRIMARY KEY (`userId`),
  CONSTRAINT `AccountCredential_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `AccountSession` (
  `tokenHash` CHAR(64) NOT NULL,
  `userId` INTEGER NOT NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`tokenHash`),
  INDEX `AccountSession_userId_idx` (`userId`),
  INDEX `AccountSession_expiresAt_idx` (`expiresAt`),
  CONSTRAINT `AccountSession_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
