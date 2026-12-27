-- Issue #39：books.user_id 由 bigint 改为 varchar(64)，与 bill/type/budget 等表的 ObjectId 口径对齐
-- 背景：JWT userid 为 Mongo ObjectId 字符串，bigint 列在严格模式下 INSERT 报 1265 Data truncated，
--       导致新建账本返回「系统错误」。
-- 执行前确认：SELECT id, name, user_id FROM books; 确认无真实用户数据（现存应为 user_id=1 的测试残留）。
-- 执行后校验：SHOW COLUMNS FROM books; 确认 user_id 为 varchar(64)；SELECT COUNT(*) FROM books WHERE user_id REGEXP '^[0-9a-f]{24}$'; 应为 0（无 ObjectId 行，迁移后新建的除外）。

ALTER TABLE `books`
  MODIFY COLUMN `user_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '用户ID（Mongo ObjectId 字符串）';

-- 清理早期整数 userid 测试残留（与线上任何账号都对不上）
DELETE FROM `books` WHERE `user_id` = '1';

-- 回滚（仅当确认无 ObjectId 账本数据时）：
-- DELETE FROM `books` WHERE `user_id` REGEXP '^[0-9a-f]{24}$';
-- ALTER TABLE `books` MODIFY COLUMN `user_id` bigint DEFAULT NULL;
