-- Issue #50 清理已删除分类遗留的孤儿预算行（budget / budget_monthly 指向已软删或不存在的分类）
-- 孤儿行定义：scope = 'category' 且 category_id 指向 type 表中不存在或 is_delete = 1 的分类（关联 t.is_delete = 0 后 t.id IS NULL）。
-- 注意：scope = 'total' 的行 category_id = 0 是哨兵值，type 表设计上无 id = 0 的行，不属于孤儿行；
--       盘点/备份/DELETE/复盘点必须统一带 scope = 'category'（并加 category_id <> 0），否则会误删总预算行。
-- 说明：budget_monthly 的孤儿判定与 budget 同口径（按 category_id，不按 book_id），无表结构变更。
-- 执行顺序：先执行步骤 1 盘点 SELECT，人工确认后再执行步骤 2 备份与步骤 3 DELETE，
--           最后执行步骤 4 复盘点，结果应为 0 行。
-- 回滚方式见文件末尾注释。

-- 1. 盘点孤儿行（人工确认后再执行后方备份与 DELETE）
SELECT b.id, b.user_id, b.book_id, b.scope, b.category_id, b.amount
FROM `budget` b
LEFT JOIN `type` t ON t.id = b.category_id AND t.is_delete = 0
WHERE b.scope = 'category' AND b.category_id <> 0 AND t.id IS NULL;

SELECT bm.id, bm.user_id, bm.book_id, bm.month, bm.scope, bm.category_id, bm.amount
FROM `budget_monthly` bm
LEFT JOIN `type` t ON t.id = bm.category_id AND t.is_delete = 0
WHERE bm.scope = 'category' AND bm.category_id <> 0 AND t.id IS NULL;

-- 2. 备份孤儿行
CREATE TABLE IF NOT EXISTS `budget_orphan_backup_p15` AS SELECT b.`id`, b.`user_id`, b.`book_id`, b.`scope`, b.`category_id`, b.`amount`, b.`updated_at` FROM `budget` b LEFT JOIN `type` t ON t.id = b.category_id AND t.is_delete = 0 WHERE b.scope = 'category' AND b.category_id <> 0 AND t.id IS NULL;

CREATE TABLE IF NOT EXISTS `budget_monthly_orphan_backup_p15` AS SELECT bm.`id`, bm.`user_id`, bm.`book_id`, bm.`month`, bm.`scope`, bm.`category_id`, bm.`amount`, bm.`carried_in`, bm.`updated_at` FROM `budget_monthly` bm LEFT JOIN `type` t ON t.id = bm.category_id AND t.is_delete = 0 WHERE bm.scope = 'category' AND bm.category_id <> 0 AND t.id IS NULL;

-- 3. 删除孤儿行（与盘点同口径）
DELETE b FROM `budget` b LEFT JOIN `type` t ON t.id = b.category_id AND t.is_delete = 0 WHERE b.scope = 'category' AND b.category_id <> 0 AND t.id IS NULL;

DELETE bm FROM `budget_monthly` bm LEFT JOIN `type` t ON t.id = bm.category_id AND t.is_delete = 0 WHERE bm.scope = 'category' AND bm.category_id <> 0 AND t.id IS NULL;

-- 4. 复盘点（预计 0 行）
SELECT b.id, b.user_id, b.book_id, b.scope, b.category_id, b.amount
FROM `budget` b
LEFT JOIN `type` t ON t.id = b.category_id AND t.is_delete = 0
WHERE b.scope = 'category' AND b.category_id <> 0 AND t.id IS NULL;

SELECT bm.id, bm.user_id, bm.book_id, bm.month, bm.scope, bm.category_id, bm.amount
FROM `budget_monthly` bm
LEFT JOIN `type` t ON t.id = bm.category_id AND t.is_delete = 0
WHERE bm.scope = 'category' AND bm.category_id <> 0 AND t.id IS NULL;

-- 回滚说明：如需恢复已清理的孤儿行，请手动执行以下语句（逐行去掉行首注释后执行，注意本注释不含分号）：
-- INSERT INTO `budget` (id, user_id, book_id, scope, category_id, amount, updated_at) SELECT `id`, `user_id`, `book_id`, `scope`, `category_id`, `amount`, `updated_at` FROM `budget_orphan_backup_p15`
-- INSERT INTO `budget_monthly` (id, user_id, book_id, month, scope, category_id, amount, carried_in, updated_at) SELECT `id`, `user_id`, `book_id`, `month`, `scope`, `category_id`, `amount`, `carried_in`, `updated_at` FROM `budget_monthly_orphan_backup_p15`
-- 确认恢复完成后如需删除备份表，请单独手动执行 DROP TABLE 操作，切勿写入本文件的行注释中
