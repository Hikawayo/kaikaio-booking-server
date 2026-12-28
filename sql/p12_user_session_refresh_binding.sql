-- Issue #40 刷新令牌与会话绑定：防止刷新令牌绕过会话撤销
ALTER TABLE `user_session`
  ADD COLUMN `refresh_hash` CHAR(64) DEFAULT NULL COMMENT 'sha256(refresh token)，刷新令牌与会话绑定' AFTER `token_hash`,
  ADD INDEX `idx_refresh_hash` (`refresh_hash`);

CREATE TABLE IF NOT EXISTS `user_session_token` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `session_id` INT UNSIGNED NOT NULL,
  `token_hash` CHAR(64) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_token_hash` (`token_hash`),
  INDEX `idx_session_id` (`session_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='会话签发过的 access token 哈希（#40）';

INSERT IGNORE INTO `user_session_token` (`session_id`, `token_hash`)
  SELECT `id`, `token_hash` FROM `user_session`;

-- 回滚：DROP TABLE `user_session_token`; ALTER TABLE `user_session` DROP INDEX `idx_refresh_hash`, DROP COLUMN `refresh_hash`;
