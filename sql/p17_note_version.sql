-- Issue #67：note 表增加乐观锁版本号 version（笔记多端编辑冲突检测）
-- 依据：前端离线队列回放 update/delete 时携带 base_version；参照 bill 表 version 字段（p9/#45）。
-- 语义：新插入为 0；每次 UPDATE 成功 version = version + 1；update 带 base_version 时 WHERE 追加 version = ?。
-- 执行前盘点：下方 SELECT 结果为 0 表示尚未加列；为 1 表示已加列（下方幂等段会安全跳过）。
-- 执行后校验：SHOW COLUMNS FROM `note`; 确认 version bigint NOT NULL DEFAULT 0 存在。
-- 回滚方式：见文件末尾注释中的 ALTER TABLE `note` DROP COLUMN `version`;（需确认后手动执行）。

-- 1. 执行前盘点
SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'note' AND column_name = 'version';

-- 2. 幂等加列
SET @col_exists = (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'note' AND column_name = 'version');
SET @ddl = IF(@col_exists = 0, 'ALTER TABLE `note` ADD COLUMN `version` bigint NOT NULL DEFAULT 0 COMMENT ''行版本号，每次写操作 +1；新插入为 0'' AFTER `update_time`', 'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 3. 执行后校验
SHOW COLUMNS FROM `note`;

-- 回滚（确认后手动执行）：ALTER TABLE `note` DROP COLUMN `version`;
