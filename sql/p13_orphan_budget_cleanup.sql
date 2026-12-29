-- Issue #47 清理 #42 修复前遗留的孤儿预算行（budget / budget_monthly 指向已删除账本）
-- 孤儿行定义：budget / budget_monthly.book_id 在 books 表中无对应记录（bk.id IS NULL）。
-- 注意：book_id=0 是虚拟默认账本，默认账本配置在 books 表没有 id=0 的行，不属于孤儿行；
--       盘点/备份/DELETE/复盘点必须统一排除 book_id=0，否则会误删默认账本预算。
-- 执行顺序：先执行步骤 1 盘点 SELECT，人工确认后再执行步骤 2 备份与步骤 3 DELETE，
--           最后执行步骤 4 复盘点，结果应为 0 行。
-- 无表结构变更；删除前已备份，回滚方式见文件末尾注释。

-- 1. 盘点孤儿行（人工确认后再执行后方备份与 DELETE）
SELECT b.id, b.user_id, b.book_id, b.scope, b.category_id, b.amount
FROM `budget` b
LEFT JOIN `books` bk ON bk.id = b.book_id
WHERE bk.id IS NULL AND b.book_id <> 0;

SELECT bm.id, bm.user_id, bm.book_id, bm.month, bm.scope, bm.category_id, bm.amount
FROM `budget_monthly` bm
LEFT JOIN `books` bk ON bk.id = bm.book_id
WHERE bk.id IS NULL AND bm.book_id <> 0;

-- 2. 备份孤儿行
CREATE TABLE IF NOT EXISTS `budget_orphan_backup_p13` AS SELECT b.`id`, b.`user_id`, b.`book_id`, b.`scope`, b.`category_id`, b.`amount`, b.`updated_at` FROM `budget` b LEFT JOIN `books` bk ON bk.id = b.book_id WHERE bk.id IS NULL AND b.book_id <> 0;

CREATE TABLE IF NOT EXISTS `budget_monthly_orphan_backup_p13` AS SELECT bm.`id`, bm.`user_id`, bm.`book_id`, bm.`month`, bm.`scope`, bm.`category_id`, bm.`amount`, bm.`carried_in`, bm.`updated_at` FROM `budget_monthly` bm LEFT JOIN `books` bk ON bk.id = bm.book_id WHERE bk.id IS NULL AND bm.book_id <> 0;

-- 3. 删除孤儿行（与盘点同口径）
DELETE b FROM `budget` b LEFT JOIN `books` bk ON bk.id = b.book_id WHERE bk.id IS NULL AND b.book_id <> 0;

DELETE bm FROM `budget_monthly` bm LEFT JOIN `books` bk ON bk.id = bm.book_id WHERE bk.id IS NULL AND bm.book_id <> 0;

-- 4. 复盘点（预计 0 行）
SELECT b.id, b.user_id, b.book_id, b.scope, b.category_id, b.amount
FROM `budget` b
LEFT JOIN `books` bk ON bk.id = b.book_id
WHERE bk.id IS NULL AND b.book_id <> 0;

SELECT bm.id, bm.user_id, bm.book_id, bm.month, bm.scope, bm.category_id, bm.amount
FROM `budget_monthly` bm
LEFT JOIN `books` bk ON bk.id = bm.book_id
WHERE bk.id IS NULL AND bm.book_id <> 0;

-- 回滚：INSERT INTO `budget` (id, user_id, book_id, scope, category_id, amount, updated_at) SELECT * FROM `budget_orphan_backup_p13`; INSERT INTO `budget_monthly` (id, user_id, book_id, month, scope, category_id, amount, carried_in, updated_at) SELECT * FROM `budget_monthly_orphan_backup_p13`; DROP TABLE `budget_orphan_backup_p13`, `budget_monthly_orphan_backup_p13`;
