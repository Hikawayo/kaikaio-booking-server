import { app, mock, assert } from 'egg-mock/bootstrap';

describe('test/app/service/type.test.ts', () => {
  describe('TypeService', () => {
    let ctx: any;

    // 在所有测试运行前初始化 mock 上下文
    before(() => {
      // 创建模拟的请求上下文
      ctx = app.mockContext();
    });

    /**
     * 测试 list 方法：获取标签列表
     */
    describe('list()', () => {
      it('should return type list with correct structure', async () => {
        // 模拟数据库返回的标签列表数据
        const mockResult = [
          { id: 1, name: '餐饮', type: '1', icon: 'icon-food' },
          { id: 2, name: '交通', type: '1', icon: 'icon-transport' },
        ];

        // 模拟 app.mysql.query 方法
        mock(app, 'mysql', {
          query: async (sql: string) => {
            if (!sql) return [];
            return mockResult;
          },
        });

        // 调用 service 方法
        const result = await ctx.service.type.list();

        // 验证返回结果结构
        assert(result);
        assert(Array.isArray(result));
        assert(result.length === 2);
        assert(result[0].id === 1);
        assert(result[0].name === '餐饮');
        assert(result[0].type === '1');
      });

      it('should return empty array when no types exist', async () => {
        // 模拟数据库返回空结果
        mock(app, 'mysql', {
          query: async () => [],
        });

        const result = await ctx.service.type.list();

        assert(result);
        assert(Array.isArray(result));
        assert(result.length === 0);
      });

      it('should handle errors and return null', async () => {
        // 模拟数据库查询抛出异常
        mock(app, 'mysql', {
          query: async () => {
            throw new Error('Database error');
          },
        });

        const result = await ctx.service.type.list();

        // 验证异常被捕获并返回 null
        assert(result === null);
      });
    });

    /**
     * 测试 update 方法：改名时同步历史账单快照
     */
    describe('update()', () => {
      it('should update type and sync active bill snapshot without bumping version when name changes', async () => {
        const calls: { sql: string; params?: any[] }[] = [];
        let committed = 0;
        let rolledBack = 0;
        const fakeConn = {
          query: async (sql: string, params?: any[]) => {
            calls.push({ sql, params });
            if (sql.includes('SELECT name')) return [ { name: '旧名' } ];
            if (sql.includes('UPDATE type')) return { affectedRows: 1 };
            return { affectedRows: 2 };
          },
          commit: async () => { committed++; },
          rollback: async () => { rolledBack++; },
        };
        mock(app, 'mysql', {
          beginTransaction: async () => fakeConn,
        });

        const result = await ctx.service.type.update({
          id: 5,
          name: '新餐饮',
          type: '1',
          icon: 'icon-new',
          user_id: 1,
        } as any);

        assert(result);
        assert.strictEqual((result as any).affectedRows, 1);
        assert.strictEqual(calls.length, 3);
        assert(calls[0].sql.includes('SELECT name FROM type'));
        assert.deepEqual(calls[0].params, [ 5, 1 ]);
        assert(calls[1].sql.includes('UPDATE type SET name = ?'));
        assert.deepEqual(calls[1].params, [ '新餐饮', '1', 'icon-new', 5, 1 ]);
        assert(calls[2].sql.includes('UPDATE bill SET type_name = ?'));
        assert(calls[2].sql.includes('deleted_at IS NULL'));
        assert(!calls[2].sql.includes('version'));
        assert.deepEqual(calls[2].params, [ '新餐饮', 1, 5 ]);
        assert.strictEqual(committed, 1);
        assert.strictEqual(rolledBack, 0);
      });

      it('should only select and update type without syncing bill snapshot when name is unchanged', async () => {
        const calls: { sql: string; params?: any[] }[] = [];
        let committed = 0;
        let rolledBack = 0;
        const fakeConn = {
          query: async (sql: string, params?: any[]) => {
            calls.push({ sql, params });
            if (sql.includes('SELECT name')) return [ { name: '餐饮' } ];
            return { affectedRows: 1 };
          },
          commit: async () => { committed++; },
          rollback: async () => { rolledBack++; },
        };
        mock(app, 'mysql', {
          beginTransaction: async () => fakeConn,
        });

        const result = await ctx.service.type.update({
          id: 5,
          name: '餐饮',
          type: '2',
          icon: 'icon-new',
          user_id: 1,
        } as any);

        assert(result);
        assert.strictEqual((result as any).affectedRows, 1);
        assert.strictEqual(calls.length, 2);
        assert(calls[0].sql.includes('SELECT name FROM type'));
        assert(calls[1].sql.includes('UPDATE type SET name = ?'));
        assert(calls.every(c => !c.sql.includes('UPDATE bill')));
        assert.strictEqual(committed, 1);
        assert.strictEqual(rolledBack, 0);
      });

      it('should commit and return affectedRows 0 without any update when type does not exist', async () => {
        const calls: { sql: string; params?: any[] }[] = [];
        let committed = 0;
        let rolledBack = 0;
        const fakeConn = {
          query: async (sql: string, params?: any[]) => {
            calls.push({ sql, params });
            return [];
          },
          commit: async () => { committed++; },
          rollback: async () => { rolledBack++; },
        };
        mock(app, 'mysql', {
          beginTransaction: async () => fakeConn,
        });

        const result = await ctx.service.type.update({
          id: 5,
          name: '新餐饮',
          type: '1',
          icon: 'icon-new',
          user_id: 1,
        } as any);

        assert(result);
        assert.strictEqual((result as any).affectedRows, 0);
        assert.strictEqual((result as any).insertId, 0);
        assert.strictEqual(calls.length, 1);
        assert(calls[0].sql.includes('SELECT name FROM type'));
        assert(calls.every(c => !c.sql.includes('UPDATE')));
        assert.strictEqual(committed, 1);
        assert.strictEqual(rolledBack, 0);
      });

      it('should rollback and rethrow when bill sync fails', async () => {
        let committed = 0;
        let rolledBack = 0;
        const fakeConn = {
          query: async (sql: string) => {
            if (sql.includes('SELECT name')) return [ { name: '旧名' } ];
            if (sql.includes('UPDATE type')) return { affectedRows: 1 };
            throw new Error('bill sync failed');
          },
          commit: async () => { committed++; },
          rollback: async () => { rolledBack++; },
        };
        mock(app, 'mysql', {
          beginTransaction: async () => fakeConn,
        });

        let caught: any;
        try {
          await ctx.service.type.update({
            id: 5,
            name: '新餐饮',
            type: '1',
            icon: 'icon-new',
            user_id: 1,
          } as any);
        } catch (e) {
          caught = e;
        }

        assert(caught);
        assert.strictEqual(caught.message, 'bill sync failed');
        assert.strictEqual(committed, 0);
        assert.strictEqual(rolledBack, 1);
      });
    });

    /**
     * 测试 delete 方法：软删分类时清理分类预算
     */
    describe('delete()', () => {
      it('should soft delete type and delete category budget in same transaction', async () => {
        const calls: { sql: string; params?: any[] }[] = [];
        let committed = 0;
        let rolledBack = 0;
        const fakeConn = {
          query: async (sql: string, params?: any[]) => {
            calls.push({ sql, params });
            if (sql.includes('UPDATE type')) return { affectedRows: 1 };
            return { affectedRows: 1 };
          },
          commit: async () => { committed++; },
          rollback: async () => { rolledBack++; },
        };
        mock(app, 'mysql', {
          beginTransaction: async () => fakeConn,
        });

        const result = await ctx.service.type.delete(5, '1');

        assert(result);
        assert.strictEqual((result as any).affectedRows, 1);
        assert.strictEqual(calls.length, 3);
        assert(calls[0].sql.includes('UPDATE type SET is_delete = 1'));
        assert(calls[1].sql.includes('DELETE FROM budget'));
        assert(!calls[1].sql.includes('DELETE FROM budget_monthly'));
        assert(calls[1].sql.includes("scope = 'category'"));
        assert(calls[1].sql.includes('category_id = ?'));
        assert.deepEqual(calls[1].params, [ '1', 5 ]);
        assert(calls[2].sql.includes('DELETE FROM budget_monthly'));
        assert(calls[2].sql.includes("scope = 'category'"));
        assert(calls[2].sql.includes('category_id = ?'));
        assert.deepEqual(calls[2].params, [ '1', 5 ]);
        assert.strictEqual(committed, 1);
        assert.strictEqual(rolledBack, 0);
      });
    });
  });
});
