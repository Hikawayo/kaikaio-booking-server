-- Issue #55：补建 note 表（用户笔记），修复 /api/note/* 因缺表导致的查询/写入失败
-- 依据：
--   1. user_id varchar(64)：JWT ctx.state.user.userid 是 Mongo ObjectId 字符串；同库 books.user_id 已在 #39/p11 改为 varchar(64)，bill/type 亦为 varchar。
--   2. create_time/update_time bigint：src/controller/note.ts 写入 new Date().getTime()（毫秒数字），用 datetime 会在严格模式插值失败。
--   3. 索引 (user_id, create_time) 匹配 SELECT ... FROM note WHERE user_id = ? ORDER BY create_time DESC。
-- 执行前确认：先执行下方盘点 SELECT，结果计数应为 0（执行前应为 0 行）；若已有该表则跳过建表。
-- 执行后校验：SHOW COLUMNS FROM `note`; 与 SHOW INDEX FROM `note`; 确认字段类型、注释与 idx_user_create 索引符合预期。
-- 回滚方式：见文件末尾注释中的 DROP TABLE IF EXISTS `note`;（会删除全表数据，需确认后手动执行）。

-- 1. 执行前盘点
SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'note';

-- 2. 建表 DDL
CREATE TABLE IF NOT EXISTS `note` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '用户ID（Mongo ObjectId 字符串）',
  `content` text NOT NULL,
  `create_time` bigint NOT NULL COMMENT '创建时间（毫秒时间戳）',
  `update_time` bigint NOT NULL COMMENT '更新时间（毫秒时间戳）',
  PRIMARY KEY (`id`),
  KEY `idx_user_create` (`user_id`, `create_time`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户笔记';

-- 3. 执行后校验
SHOW COLUMNS FROM `note`;
SHOW INDEX FROM `note`;

-- 回滚（确认删除该表及全部数据后手动执行）：
-- DROP TABLE IF EXISTS `note`;
