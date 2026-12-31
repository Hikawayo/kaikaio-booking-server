import { app, mock, assert } from 'egg-mock/bootstrap';

describe('test/app/service/note.test.ts', () => {
  describe('NoteService', () => {
    let ctx: any;

    before(() => {
      ctx = app.mockContext();
    });

    /**
     * 测试 list 方法：获取笔记列表
     */
    describe('list()', () => {
      it('should return note list', async () => {
        const mockResult = [
          { id: 1, content: 'Note 1', create_time: '2026-01-01', update_time: '2026-01-01' },
          { id: 2, content: 'Note 2', create_time: '2026-01-02', update_time: '2026-01-02' },
        ];

        mock(app, 'mysql', {
          query: async () => mockResult,
        });

        const result = await ctx.service.note.list(1);

        assert(result);
        assert(Array.isArray(result));
        assert(result.length === 2);
        assert(result[0].id === 1);
        assert(result[0].content === 'Note 1');
      });

      it('should return empty array when no notes', async () => {
        const mockResult: any[] = [];

        mock(app, 'mysql', {
          query: async () => mockResult,
        });

        const result = await ctx.service.note.list(1);

        assert(result);
        assert(Array.isArray(result));
        assert(result.length === 0);
      });

      it('should rethrow database errors so controller can return 500', async () => {
        mock(app, 'mysql', {
          query: async () => {
            throw new Error('Database error');
          },
        });

        let threw = false;
        try {
          await ctx.service.note.list(1);
        } catch (e) {
          threw = true;
        }
        assert(threw === true);
      });

      it('should select version and normalize string version to number', async () => {
        let capturedSql = '';
        mock(app, 'mysql', {
          query: async (sql: string) => {
            capturedSql = sql;
            return [
              { id: 1, content: 'Note 1', create_time: 1, update_time: 2, version: '7' },
            ];
          },
        });

        const result = await ctx.service.note.list(1);

        assert(capturedSql.includes('version'));
        assert(result);
        assert(result.length === 1);
        assert(result[0].version === 7);
        assert(typeof result[0].version === 'number');
      });
    });

    /**
     * 测试 add 方法：新增笔记
     */
    describe('add()', () => {
      it('should add a note successfully', async () => {
        const noteParams = {
          user_id: 1,
          content: 'New Note',
        };

        mock(app, 'mysql', {
          insert: async () => ({
            affectedRows: 1,
            insertId: 5,
          }),
        });

        const result = await ctx.service.note.add(noteParams);

        assert(result);
        assert(result.affectedRows === 1);
        assert(result.insertId === 5);
      });

      it('should handle errors and return null', async () => {
        mock(app, 'mysql', {
          insert: async () => {
            throw new Error('Database error');
          },
        });

        const result = await ctx.service.note.add({ user_id: 1, content: 'Test' });

        assert(result === null);
      });
    });

    /**
     * 测试 delete 方法：删除笔记
     */
    describe('delete()', () => {
      it('should delete note successfully', async () => {
        mock(app, 'mysql', {
          delete: async () => ({
            affectedRows: 1,
          }),
        });

        const result = await ctx.service.note.delete(1, 1);

        assert(result);
        assert(result.affectedRows === 1);
      });

      it('should handle non-existent note', async () => {
        mock(app, 'mysql', {
          delete: async () => ({
            affectedRows: 0,
          }),
        });

        const result = await ctx.service.note.delete(999, 1);

        assert(result);
        assert(result.affectedRows === 0);
      });

      it('should handle errors and return null', async () => {
        mock(app, 'mysql', {
          delete: async () => {
            throw new Error('Database error');
          },
        });

        const result = await ctx.service.note.delete(1, 1);

        assert(result === null);
      });

      it('should delete with base_version via parameterized query', async () => {
        let capturedSql = '';
        let capturedParams: any[] = [];
        mock(app, 'mysql', {
          query: async (sql: string, params: any[]) => {
            capturedSql = sql.replace(/\s+/g, ' ').trim();
            capturedParams = params;
            return { affectedRows: 1 };
          },
        });

        const result: any = await ctx.service.note.delete(1, 1, 3);

        assert(capturedSql.includes('DELETE FROM note WHERE id = ? AND user_id = ? AND version = ?'));
        assert.deepEqual(capturedParams, [ 1, 1, 3 ]);
        assert(result);
        assert(result.affectedRows === 1);
      });

      it('should return conflict with normalized current row when base_version mismatches', async () => {
        let callCount = 0;
        let selectSql = '';
        let selectParams: any[] = [];
        mock(app, 'mysql', {
          query: async (sql: string, params: any[]) => {
            callCount++;
            if (callCount === 1) {
              return { affectedRows: 0 };
            }
            selectSql = sql.replace(/\s+/g, ' ').trim();
            selectParams = params;
            return [
              { id: 1, content: '其他设备', create_time: 1, update_time: 2, version: '1' },
            ];
          },
        });

        const result: any = await ctx.service.note.delete(1, 1, 3);

        assert(selectSql.includes('SELECT id, content, create_time, update_time, version FROM note WHERE id = ? AND user_id = ? LIMIT 1'));
        assert.deepEqual(selectParams, [ 1, 1 ]);
        assert(result);
        assert(result.status === 'conflict');
        assert(result.current.id === 1);
        assert(result.current.content === '其他设备');
        assert(result.current.version === 1);
        assert(typeof result.current.version === 'number');
      });

      it('should return not_found when base_version provided and row does not exist', async () => {
        let callCount = 0;
        mock(app, 'mysql', {
          query: async () => {
            callCount++;
            if (callCount === 1) {
              return { affectedRows: 0 };
            }
            return [];
          },
        });

        const result: any = await ctx.service.note.delete(1, 1, 3);

        assert(result);
        assert(result.status === 'not_found');
        assert(!('affectedRows' in result));
      });

      it('should return null when base_version query throws', async () => {
        mock(app, 'mysql', {
          query: async () => {
            throw new Error('Database error');
          },
        });

        const result = await ctx.service.note.delete(1, 1, 3);

        assert(result === null);
      });
    });

    /**
     * 测试 update 方法：修改笔记
     */
    describe('update()', () => {
      it('should update note successfully without base_version', async () => {
        let capturedSql = '';
        let capturedParams: any[] = [];
        mock(app, 'mysql', {
          query: async (sql: string, params: any[]) => {
            capturedSql = sql.replace(/\s+/g, ' ').trim();
            capturedParams = params;
            return { affectedRows: 1 };
          },
        });

        const result = await ctx.service.note.update({
          id: 1,
          user_id: 1,
          content: 'Updated Note',
          update_time: 1710000000000,
        });

        assert(
          capturedSql.includes('UPDATE note SET content = ?, update_time = ?, version = version + 1 WHERE id = ? AND user_id = ?')
        );
        assert(!capturedSql.includes('version = ?'));
        assert.deepEqual(capturedParams, [ 'Updated Note', 1710000000000, 1, 1 ]);
        assert(result);
        assert((result as any).affectedRows === 1);
      });

      it('should append version condition and param when base_version provided', async () => {
        let capturedSql = '';
        let capturedParams: any[] = [];
        mock(app, 'mysql', {
          query: async (sql: string, params: any[]) => {
            capturedSql = sql.replace(/\s+/g, ' ').trim();
            capturedParams = params;
            return { affectedRows: 1 };
          },
        });

        const result = await ctx.service.note.update({
          id: 1,
          user_id: 1,
          content: 'Updated Note',
          update_time: 1710000000000,
          version: 3,
        });

        assert(
          capturedSql.includes('UPDATE note SET content = ?, update_time = ?, version = version + 1 WHERE id = ? AND user_id = ? AND version = ?')
        );
        assert.deepEqual(capturedParams, [ 'Updated Note', 1710000000000, 1, 1, 3 ]);
        assert(result);
        assert((result as any).affectedRows === 1);
      });

      it('should omit update_time from SET when update_time is undefined', async () => {
        let capturedSql = '';
        let capturedParams: any[] = [];
        mock(app, 'mysql', {
          query: async (sql: string, params: any[]) => {
            capturedSql = sql.replace(/\s+/g, ' ').trim();
            capturedParams = params;
            return { affectedRows: 1 };
          },
        });

        await ctx.service.note.update({
          id: 5,
          user_id: 1,
          content: '只更新内容',
        });

        assert(!capturedSql.includes('update_time'));
        assert(
          capturedSql.includes('UPDATE note SET content = ?, version = version + 1 WHERE id = ? AND user_id = ?')
        );
        assert.deepEqual(capturedParams, [ '只更新内容', 5, 1 ]);
      });

      it('should omit update_time and append base_version when both apply', async () => {
        let capturedSql = '';
        let capturedParams: any[] = [];
        mock(app, 'mysql', {
          query: async (sql: string, params: any[]) => {
            capturedSql = sql.replace(/\s+/g, ' ').trim();
            capturedParams = params;
            return { affectedRows: 1 };
          },
        });

        await ctx.service.note.update({
          id: 5,
          user_id: 1,
          content: '只更新内容',
          version: 2,
        });

        assert(!capturedSql.includes('update_time'));
        assert(
          capturedSql.includes('UPDATE note SET content = ?, version = version + 1 WHERE id = ? AND user_id = ? AND version = ?')
        );
        assert.deepEqual(capturedParams, [ '只更新内容', 5, 1, 2 ]);
      });

      it('should return conflict with normalized current row when base_version mismatches', async () => {
        let callCount = 0;
        let selectSql = '';
        let selectParams: any[] = [];
        mock(app, 'mysql', {
          query: async (sql: string, params: any[]) => {
            callCount++;
            if (callCount === 1) {
              return { affectedRows: 0 };
            }
            selectSql = sql.replace(/\s+/g, ' ').trim();
            selectParams = params;
            return [
              { id: 1, content: '其他设备', create_time: 1, update_time: 2, version: '5' },
            ];
          },
        });

        const result: any = await ctx.service.note.update({
          id: 1,
          user_id: 1,
          content: 'Updated Note',
          update_time: 1710000000000,
          version: 3,
        });

        assert(selectSql.includes('SELECT id, content, create_time, update_time, version FROM note WHERE id = ? AND user_id = ? LIMIT 1'));
        assert.deepEqual(selectParams, [ 1, 1 ]);
        assert(result);
        assert(result.status === 'conflict');
        assert(result.current.id === 1);
        assert(result.current.content === '其他设备');
        assert(result.current.version === 5);
        assert(typeof result.current.version === 'number');
      });

      it('should return not_found when base_version provided and row does not exist', async () => {
        let callCount = 0;
        mock(app, 'mysql', {
          query: async () => {
            callCount++;
            if (callCount === 1) {
              return { affectedRows: 0 };
            }
            return [];
          },
        });

        const result: any = await ctx.service.note.update({
          id: 1,
          user_id: 1,
          content: 'Updated Note',
          update_time: 1710000000000,
          version: 3,
        });

        assert(result);
        assert(result.status === 'not_found');
        assert(!('affectedRows' in result));
      });

      it('should return affectedRows 0 result without base_version', async () => {
        mock(app, 'mysql', {
          query: async () => ({ affectedRows: 0 }),
        });

        const result: any = await ctx.service.note.update({
          id: 999,
          user_id: 1,
          content: 'Updated Note',
        });

        assert(result);
        assert(result.affectedRows === 0);
        assert(!('status' in result));
      });

      it('should rethrow database errors so controller can return 500', async () => {
        mock(app, 'mysql', {
          query: async () => {
            throw new Error('Database error');
          },
        });

        // 异常向上抛（controller 统一回 500）；仅 affectedRows === 0 表示未命中（404）
        let threw = false;
        try {
          await ctx.service.note.update({ id: 1, user_id: 1, content: 'Test' });
        } catch (e) {
          threw = true;
        }
        assert(threw === true);
      });
    });

    describe('update() 越权回归', () => {
      it('WHERE 必须同时约束 id 和 user_id，SET 只包含 content/update_time', async () => {
        let capturedSql = '';
        let capturedParams: any[] = [];
        mock(app, 'mysql', {
          query: async (sql: string, params: any[]) => {
            capturedSql = sql.replace(/\s+/g, ' ').trim();
            capturedParams = params;
            return { affectedRows: 1 };
          },
        });

        const result = await ctx.service.note.update({
          id: 5,
          user_id: 1,
          content: '更新后的笔记',
          update_time: 1710000000000,
        });

        assert(capturedSql.includes('WHERE'));
        assert(capturedSql.includes('id = ?'));
        assert(capturedSql.includes('user_id = ?'));
        assert.deepEqual(capturedParams, [ '更新后的笔记', 1710000000000, 5, 1 ]);
        assert(capturedParams.includes(5));
        assert(capturedParams.includes(1));
        assert(result);
        assert((result as any).affectedRows === 1);
      });

      it('update_time 为 undefined 时不写入 SET', async () => {
        let capturedSql = '';
        let capturedParams: any[] = [];
        mock(app, 'mysql', {
          query: async (sql: string, params: any[]) => {
            capturedSql = sql.replace(/\s+/g, ' ').trim();
            capturedParams = params;
            return { affectedRows: 1 };
          },
        });

        await ctx.service.note.update({
          id: 5,
          user_id: 1,
          content: '只更新内容',
        });

        assert(!capturedSql.includes('update_time'));
        assert.deepEqual(capturedParams, [ '只更新内容', 5, 1 ]);
      });

      it('affectedRows 为 0 时返回 affectedRows === 0', async () => {
        mock(app, 'mysql', {
          query: async () => ({ affectedRows: 0 }),
        });

        const result: any = await ctx.service.note.update({
          id: 5,
          user_id: 1,
          content: '不存在',
        });

        assert(result);
        assert(result.affectedRows === 0);
      });
    });
  });
});
