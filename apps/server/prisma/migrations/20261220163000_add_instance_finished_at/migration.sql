ALTER TABLE `FlowInstance` ADD COLUMN `finishedAt` DATETIME(3) NULL;
CREATE INDEX `FlowInstance_finishedAt_idx` ON `FlowInstance` (`finishedAt`);

UPDATE `FlowInstance` AS instance
JOIN (
    SELECT task.`instanceId`, MAX(audit.`createdAt`) AS finishedAt
    FROM `Task` AS task
    JOIN `AuditLog` AS audit
      ON audit.`objectType` = 'task'
      AND CAST(audit.`objectId` AS BINARY) = CAST(task.`id` AS BINARY)
    WHERE audit.`action` IN ('TASK_APPROVAL', 'DELEGATED_APPROVAL')
    GROUP BY task.`instanceId`
) AS approvals ON approvals.`instanceId` = instance.`id`
SET instance.`finishedAt` = approvals.finishedAt
WHERE instance.`status` IN ('COMPLETED', 'REJECTED');

UPDATE `FlowInstance` AS instance
JOIN (
    SELECT `objectId`, MAX(`createdAt`) AS finishedAt
    FROM `AuditLog`
    WHERE `objectType` = 'flowInstance' AND `action` = 'INSTANCE_WITHDRAWN'
    GROUP BY `objectId`
) AS withdrawals ON CAST(withdrawals.`objectId` AS BINARY) = CAST(instance.`id` AS BINARY)
SET instance.`finishedAt` = withdrawals.finishedAt
WHERE instance.`status` = 'WITHDRAWN';
