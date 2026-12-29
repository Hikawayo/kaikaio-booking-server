-- #48 (A23) 修复：config_sync 更新分支不刷新 rev，其他设备增量拉取不可见
-- 新增全局自增序列表 sync_rev_seq：push 事务内为本次写入的每条记录显式取新 rev，
-- INSERT 与 ON DUPLICATE KEY UPDATE 分支都写入该 rev，
-- 使「修改已有配置」与其他设备按 rev > cursor 的增量 pull 保持一致可见。
-- seq 值与 config_sync 现有 max(rev) 无关（全局单调只要求自增），单行 ON DUPLICATE
-- 的行锁在并发 push 间保证取号原子性。

CREATE TABLE IF NOT EXISTS `sync_rev_seq` (
  `id` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `seq` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_seq` (`seq`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

INSERT INTO `sync_rev_seq` (`id`, `seq`) VALUES (1, 0);
