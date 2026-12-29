import { app, mock, assert } from 'egg-mock/bootstrap';

describe('test/app/service/sync.test.ts', () => {
  describe('SyncService', () => {
    let ctx: any;

    beforeEach(() => {
      ctx = app.mockContext();
    });

    describe('pull()', () => {
      it('should return full items since 0 with cursor as max rev', async () => {
        let capturedSql = '';
        const rows = [
          {
            rev: 5,
            type: 'recurring_bill',
            config_id: 'cfg-1',
            payload: '{"amount":100}',
            deleted: 0,
            updated_at: 1700000000000,
          },
          {
            rev: 9,
            type: 'bill_template',
            config_id: 'cfg-2',
            payload: null,
            deleted: 1,
            updated_at: 1700000001000,
          },
        ];

        mock(app, 'mysql', {
          query: async (sql: string) => {
            capturedSql = sql;
            return rows;
          },
        });

        const result = await ctx.service.sync.pull(1, [], 0);

        assert(result);
        assert(capturedSql.includes('rev > ?'));
        assert(capturedSql.includes('ORDER BY rev ASC'));
        assert(result.cursor === 9);
        assert(typeof result.serverTime === 'number');
        assert(result.items.length === 2);
        assert(result.items[0].rev === 5);
        assert(result.items[1].rev === 9);
        assert(result.items[1].id === 'cfg-2');
        assert(result.items[1].deleted === true);
      });

      it('should return incremental items with since as rev cursor', async () => {
        const rows = [
          {
            rev: 9,
            type: 'recurring_bill',
            config_id: 'cfg-2',
            payload: '{"amount":200}',
            deleted: 0,
            updated_at: 1700000002000,
          },
        ];

        mock(app, 'mysql', {
          query: async (sql: string, params: any[]) => {
            assert(sql.includes('rev > ?'));
            assert(params[0] === 1);
            assert(params[1] === 5);
            return rows;
          },
        });

        const result = await ctx.service.sync.pull(1, [], 5);

        assert(result);
        assert(result.cursor === 9);
        assert(result.items.length === 1);
        assert(result.items[0].rev === 9);
      });

      it('should return cursor as since when no rows', async () => {
        mock(app, 'mysql', {
          query: async () => [],
        });

        const result = await ctx.service.sync.pull(1, [], 7);

        assert(result);
        assert(result.cursor === 7);
        assert(result.items.length === 0);
        assert(typeof result.serverTime === 'number');
      });
    });

    describe('push()', () => {
      it('should accept new item and return rev and cursor', async () => {
        const calls: { sql: string; params?: any[] }[] = [];
        let seq = 100;
        let committed = 0;
        let rolledBack = 0;
        const fakeConn = {
          query: async (sql: string, params?: any[]) => {
            calls.push({ sql, params });
            if (sql.includes('sync_rev_seq')) {
              if (sql.trim().startsWith('UPDATE')) { seq++; return { affectedRows: 1 }; }
              return [{ seq }];
            }
            if (sql.includes('COUNT(*)')) return [];
            if (sql.includes('FOR UPDATE')) return [];
            if (sql.includes('INSERT INTO config_sync')) return { affectedRows: 1, insertId: 1 };
            if (sql.includes('SELECT type, config_id, rev')) {
              return [{ type: 'recurring_bill', config_id: 'cfg-1', rev: seq }];
            }
            return [];
          },
          commit: async () => { committed++; },
          rollback: async () => { rolledBack++; },
        };
        mock(app, 'mysql', {
          beginTransaction: async () => fakeConn,
        });

        const result = await ctx.service.sync.push(1, [{
          type: 'recurring_bill',
          id: 'cfg-1',
          payload: { amount: 100 },
          deleted: false,
          updated_at: 1000,
        }]);

        assert(result);
        const upserts = calls.filter(c => c.sql.includes('INSERT INTO config_sync'));
        assert(upserts.length === 1);
        assert(upserts[0].sql.includes('ON DUPLICATE KEY UPDATE'));
        assert.deepEqual(upserts[0].params, [ 1, 'recurring_bill', 'cfg-1', '{"amount":100}', 0, 1000, 101 ]);
        assert(result.results[0].accepted === true);
        assert(result.results[0].rev === 101);
        assert(result.cursor === 101);
        assert(typeof result.serverTime === 'number');
        assert.strictEqual(committed, 1);
        assert.strictEqual(rolledBack, 0);
      });

      it('should reject older item by LWW and return existing rev', async () => {
        const calls: string[] = [];
        let seq = 100;
        let committed = 0;
        let rolledBack = 0;
        const fakeConn = {
          query: async (sql: string) => {
            calls.push(sql);
            if (sql.includes('sync_rev_seq')) {
              if (sql.trim().startsWith('UPDATE')) { seq++; return { affectedRows: 1 }; }
              return [{ seq }];
            }
            if (sql.includes('COUNT(*)')) return [];
            if (sql.includes('FOR UPDATE')) {
              return [{ type: 'recurring_bill', config_id: 'cfg-1', payload: null, deleted: 0, updated_at: 2000, rev: 7 }];
            }
            if (sql.includes('INSERT INTO config_sync')) {
              throw new Error('should not upsert rejected item');
            }
            if (sql.includes('SELECT type, config_id, rev')) {
              return [{ type: 'recurring_bill', config_id: 'cfg-1', rev: 7 }];
            }
            return [];
          },
          commit: async () => { committed++; },
          rollback: async () => { rolledBack++; },
        };
        mock(app, 'mysql', {
          beginTransaction: async () => fakeConn,
        });

        const result = await ctx.service.sync.push(1, [{
          type: 'recurring_bill',
          id: 'cfg-1',
          payload: { amount: 100 },
          deleted: false,
          updated_at: 1000,
        }]);

        assert(result);
        assert(!calls.some(sql => sql.includes('INSERT INTO config_sync')));
        assert(!calls.some(sql => sql.includes('UPDATE sync_rev_seq')));
        assert(seq === 100);
        assert(result.results[0].accepted === false);
        assert(result.results[0].updatedAt === 2000);
        assert(result.results[0].rev === 7);
        assert(result.cursor === 7);
        assert.strictEqual(committed, 1);
        assert.strictEqual(rolledBack, 0);
      });

      it('should reject new item when type limit reached', async () => {
        let seq = 100;
        let committed = 0;
        let rolledBack = 0;
        const fakeConn = {
          query: async (sql: string) => {
            if (sql.includes('sync_rev_seq')) {
              if (sql.trim().startsWith('UPDATE')) { seq++; return { affectedRows: 1 }; }
              return [{ seq }];
            }
            if (sql.includes('COUNT(*)')) return [{ type: 'recurring_bill', cnt: 50 }];
            if (sql.includes('FOR UPDATE')) return [];
            if (sql.includes('INSERT INTO config_sync')) {
              throw new Error('should not upsert over-limit item');
            }
            return [];
          },
          commit: async () => { committed++; },
          rollback: async () => { rolledBack++; },
        };
        mock(app, 'mysql', {
          beginTransaction: async () => fakeConn,
        });

        const result = await ctx.service.sync.push(1, [{
          type: 'recurring_bill',
          id: 'cfg-new',
          payload: { amount: 100 },
          deleted: false,
          updated_at: 1000,
        }]);

        assert(result);
        assert(seq === 100);
        assert(result.results[0].accepted === false);
        assert(result.results[0].rev === 0);
        assert(result.cursor === 0);
        assert.strictEqual(committed, 1);
        assert.strictEqual(rolledBack, 0);
      });

      it('should accept updated item and return its rev', async () => {
        const calls: { sql: string; params?: any[] }[] = [];
        let seq = 100;
        let committed = 0;
        let rolledBack = 0;
        const fakeConn = {
          query: async (sql: string, params?: any[]) => {
            calls.push({ sql, params });
            if (sql.includes('sync_rev_seq')) {
              if (sql.trim().startsWith('UPDATE')) { seq++; return { affectedRows: 1 }; }
              return [{ seq }];
            }
            if (sql.includes('COUNT(*)')) return [];
            if (sql.includes('FOR UPDATE')) {
              return [{ type: 'recurring_bill', config_id: 'cfg-1', payload: '{}', deleted: 0, updated_at: 1000, rev: 4 }];
            }
            if (sql.includes('INSERT INTO config_sync')) return { affectedRows: 1 };
            if (sql.includes('SELECT type, config_id, rev')) {
              return [{ type: 'recurring_bill', config_id: 'cfg-1', rev: seq }];
            }
            return [];
          },
          commit: async () => { committed++; },
          rollback: async () => { rolledBack++; },
        };
        mock(app, 'mysql', {
          beginTransaction: async () => fakeConn,
        });

        const result = await ctx.service.sync.push(1, [{
          type: 'recurring_bill',
          id: 'cfg-1',
          payload: { amount: 200 },
          deleted: false,
          updated_at: 1500,
        }]);

        assert(result);
        const upserts = calls.filter(c => c.sql.includes('INSERT INTO config_sync'));
        assert(upserts.length === 1);
        assert(upserts[0].sql.includes('rev = VALUES(rev)'));
        assert(result.results[0].accepted === true);
        assert(result.results[0].rev === 101);
        assert(result.cursor === 101);
        assert.strictEqual(committed, 1);
        assert.strictEqual(rolledBack, 0);
      });

      it('should batch multiple items into 1 count, 1 select, 1 upsert and 1 rev select', async () => {
        const calls: { sql: string; params?: any[] }[] = [];
        let seq = 100;
        let directQueryCalls = 0;
        let committed = 0;
        let rolledBack = 0;
        const fakeConn = {
          query: async (sql: string, params?: any[]) => {
            calls.push({ sql, params });
            if (sql.includes('sync_rev_seq')) {
              if (sql.trim().startsWith('UPDATE')) { seq++; return { affectedRows: 1 }; }
              return [{ seq }];
            }
            if (sql.includes('COUNT(*)')) return [];
            if (sql.includes('FOR UPDATE')) {
              return [{ type: 'recurring_bill', config_id: 'cfg-old', payload: null, deleted: 0, updated_at: 5000, rev: 9 }];
            }
            if (sql.includes('INSERT INTO config_sync')) return { affectedRows: 3 };
            if (sql.includes('SELECT type, config_id, rev')) {
              return [
                { type: 'recurring_bill', config_id: 'cfg-1', rev: 101 },
                { type: 'recurring_bill', config_id: 'cfg-2', rev: 102 },
                { type: 'bill_template', config_id: 'tpl-1', rev: 103 },
                { type: 'recurring_bill', config_id: 'cfg-old', rev: 9 },
              ];
            }
            return [];
          },
          commit: async () => { committed++; },
          rollback: async () => { rolledBack++; },
        };
        mock(app, 'mysql', {
          query: async () => {
            directQueryCalls++;
            throw new Error('push must not call app.mysql.query directly');
          },
          beginTransaction: async () => fakeConn,
        });

        const result = await ctx.service.sync.push(1, [
          { type: 'recurring_bill', id: 'cfg-1', payload: { amount: 1 }, deleted: false, updated_at: 1000 },
          { type: 'recurring_bill', id: 'cfg-2', payload: { amount: 2 }, deleted: false, updated_at: 1000 },
          { type: 'bill_template', id: 'tpl-1', payload: null, deleted: false, updated_at: 1000 },
          { type: 'recurring_bill', id: 'cfg-old', payload: { amount: 3 }, deleted: false, updated_at: 1000 },
        ]);

        assert(result);
        assert.strictEqual(calls.length, 10);
        assert.strictEqual(directQueryCalls, 0);
        const countCalls = calls.filter(c => c.sql.includes('COUNT(*)'));
        const selectCalls = calls.filter(c => c.sql.includes('FOR UPDATE'));
        const upsertCalls = calls.filter(c => c.sql.includes('INSERT INTO config_sync'));
        const revSelectCalls = calls.filter(c => c.sql.includes('SELECT type, config_id, rev'));
        assert.strictEqual(countCalls.length, 1);
        assert.strictEqual(selectCalls.length, 1);
        assert.strictEqual(upsertCalls.length, 1);
        assert.strictEqual(revSelectCalls.length, 1);
        assert(selectCalls[0].sql.includes('(type, config_id) IN ((?, ?), (?, ?), (?, ?), (?, ?))'));
        assert(upsertCalls[0].params && upsertCalls[0].params.length === 3 * 7);
        assert(revSelectCalls[0].params && revSelectCalls[0].params.length === 1 + 4 * 2);
        assert.deepEqual(result.results.map(r => r.accepted), [ true, true, true, false ]);
        assert(result.results[0].rev === 101);
        assert(result.results[1].rev === 102);
        assert(result.results[2].rev === 103);
        assert(result.results[3].rev === 9);
        assert(result.cursor === 103);
        assert.strictEqual(committed, 1);
        assert.strictEqual(rolledBack, 0);
      });

      it('should rollback and return null when upsert fails', async () => {
        let seq = 100;
        let committed = 0;
        let rolledBack = 0;
        let revSelectCalled = false;
        const fakeConn = {
          query: async (sql: string) => {
            if (sql.includes('sync_rev_seq')) {
              if (sql.trim().startsWith('UPDATE')) { seq++; return { affectedRows: 1 }; }
              return [{ seq }];
            }
            if (sql.includes('COUNT(*)')) return [];
            if (sql.includes('FOR UPDATE')) return [];
            if (sql.includes('INSERT INTO config_sync')) {
              throw new Error('upsert failed');
            }
            if (sql.includes('SELECT type, config_id, rev')) {
              revSelectCalled = true;
            }
            return [];
          },
          commit: async () => { committed++; },
          rollback: async () => { rolledBack++; },
        };
        mock(app, 'mysql', {
          beginTransaction: async () => fakeConn,
        });

        const result = await ctx.service.sync.push(1, [{
          type: 'recurring_bill',
          id: 'cfg-1',
          payload: { amount: 100 },
          deleted: false,
          updated_at: 1000,
        }]);

        assert(result === null);
        assert(!revSelectCalled);
        assert.strictEqual(committed, 0);
        assert.strictEqual(rolledBack, 1);
      });

      it('should process duplicate (type, id) within same batch in request order', async () => {
        const calls: { sql: string; params?: any[] }[] = [];
        let seq = 100;
        let committed = 0;
        let rolledBack = 0;
        const fakeConn = {
          query: async (sql: string, params?: any[]) => {
            calls.push({ sql, params });
            if (sql.includes('sync_rev_seq')) {
              if (sql.trim().startsWith('UPDATE')) { seq++; return { affectedRows: 1 }; }
              return [{ seq }];
            }
            if (sql.includes('COUNT(*)')) return [];
            if (sql.includes('FOR UPDATE')) return [];
            if (sql.includes('INSERT INTO config_sync')) return { affectedRows: 2 };
            if (sql.includes('SELECT type, config_id, rev')) {
              return [{ type: 'recurring_bill', config_id: 'cfg-dup', rev: 102 }];
            }
            return [];
          },
          commit: async () => { committed++; },
          rollback: async () => { rolledBack++; },
        };
        mock(app, 'mysql', {
          beginTransaction: async () => fakeConn,
        });

        const result = await ctx.service.sync.push(1, [
          { type: 'recurring_bill', id: 'cfg-dup', payload: { v: 1 }, deleted: false, updated_at: 1000 },
          { type: 'recurring_bill', id: 'cfg-dup', payload: { v: 2 }, deleted: false, updated_at: 1500 },
          { type: 'recurring_bill', id: 'cfg-dup', payload: { v: 3 }, deleted: false, updated_at: 1200 },
        ]);

        assert(result);
        const selectCalls = calls.filter(c => c.sql.includes('FOR UPDATE'));
        assert.strictEqual(selectCalls.length, 1);
        assert(selectCalls[0].sql.includes('(type, config_id) IN ((?, ?))'));
        assert.deepEqual(selectCalls[0].params, [ 1, 'recurring_bill', 'cfg-dup' ]);

        const upsertCalls = calls.filter(c => c.sql.includes('INSERT INTO config_sync'));
        assert.strictEqual(upsertCalls.length, 1);
        assert(upsertCalls[0].params && upsertCalls[0].params.length === 2 * 7);

        assert.strictEqual(result.results.length, 3);
        assert(result.results[0].accepted === true);
        assert(result.results[1].accepted === true);
        assert(result.results[2].accepted === false);
        assert(result.results[2].updatedAt === 1500);
        // results 的 rev 统一回填库中该行最终 rev（同 key 取最后写入值 102），与 pull 语义一致
        assert(result.results[0].rev === 102);
        assert(result.results[1].rev === 102);
        assert(result.results[2].rev === 102);
        assert(result.cursor === 102);
        assert.strictEqual(committed, 1);
        assert.strictEqual(rolledBack, 0);
      });

      it('should assign fresh increasing rev to an update so incremental pull sees it', async () => {
        const calls: { sql: string; params?: any[] }[] = [];
        const existingRev = 4;
        let seq = 100;
        let committed = 0;
        let rolledBack = 0;
        const fakeConn = {
          query: async (sql: string, params?: any[]) => {
            calls.push({ sql, params });
            if (sql.includes('sync_rev_seq')) {
              if (sql.trim().startsWith('UPDATE')) { seq++; return { affectedRows: 1 }; }
              return [{ seq }];
            }
            if (sql.includes('COUNT(*)')) return [];
            if (sql.includes('FOR UPDATE')) {
              return [{ type: 'recurring_bill', config_id: 'cfg-1', payload: '{"amount":100}', deleted: 0, updated_at: 1000, rev: existingRev }];
            }
            if (sql.includes('INSERT INTO config_sync')) return { affectedRows: 1 };
            if (sql.includes('SELECT type, config_id, rev')) {
              return [{ type: 'recurring_bill', config_id: 'cfg-1', rev: seq }];
            }
            return [];
          },
          commit: async () => { committed++; },
          rollback: async () => { rolledBack++; },
        };
        mock(app, 'mysql', {
          beginTransaction: async () => fakeConn,
        });

        const result = await ctx.service.sync.push(1, [{
          type: 'recurring_bill',
          id: 'cfg-1',
          payload: { amount: 300 },
          deleted: false,
          updated_at: 2000,
        }]);

        assert(result);
        const upserts = calls.filter(c => c.sql.includes('INSERT INTO config_sync'));
        assert(upserts.length === 1);
        assert(upserts[0].sql && upserts[0].sql.includes('rev = VALUES(rev)'));
        const params = upserts[0].params || [];
        const writtenRev = params[params.length - 1];
        assert(writtenRev > existingRev);
        assert(writtenRev === 101);
        assert(result.results[0].accepted === true);
        assert(result.results[0].rev === 101);
        assert(result.cursor === 101);
        assert.strictEqual(committed, 1);
        assert.strictEqual(rolledBack, 0);
      });

      it('should keep cursor monotonically non-decreasing for all-rejected batch', async () => {
        const calls: { sql: string; params?: any[] }[] = [];
        let seq = 100;
        let committed = 0;
        let rolledBack = 0;
        const fakeConn = {
          query: async (sql: string, params?: any[]) => {
            calls.push({ sql, params });
            if (sql.includes('sync_rev_seq')) {
              if (sql.trim().startsWith('UPDATE')) { seq++; return { affectedRows: 1 }; }
              return [{ seq }];
            }
            if (sql.includes('COUNT(*)')) return [];
            if (sql.includes('FOR UPDATE')) {
              return [
                { type: 'recurring_bill', config_id: 'cfg-1', payload: null, deleted: 0, updated_at: 2000, rev: 7 },
                { type: 'recurring_bill', config_id: 'cfg-2', payload: null, deleted: 0, updated_at: 2000, rev: 5 },
              ];
            }
            if (sql.includes('INSERT INTO config_sync')) {
              throw new Error('should not upsert rejected item');
            }
            if (sql.includes('SELECT type, config_id, rev')) {
              return [
                { type: 'recurring_bill', config_id: 'cfg-1', rev: 7 },
                { type: 'recurring_bill', config_id: 'cfg-2', rev: 5 },
              ];
            }
            return [];
          },
          commit: async () => { committed++; },
          rollback: async () => { rolledBack++; },
        };
        mock(app, 'mysql', {
          beginTransaction: async () => fakeConn,
        });

        const result = await ctx.service.sync.push(1, [
          { type: 'recurring_bill', id: 'cfg-1', payload: { amount: 100 }, deleted: false, updated_at: 1000 },
          { type: 'recurring_bill', id: 'cfg-2', payload: { amount: 200 }, deleted: false, updated_at: 1500 },
        ]);

        assert(result);
        const seqUpdates = calls.filter(c => c.sql.trim().startsWith('UPDATE') && c.sql.includes('sync_rev_seq'));
        assert.strictEqual(seqUpdates.length, 0);
        assert(seq === 100);
        assert.deepEqual(result.results.map(r => r.accepted), [ false, false ]);
        assert(result.results[0].rev === 7);
        assert(result.results[1].rev === 5);
        assert(result.cursor === 7);
        assert(result.cursor > 0);
        assert.strictEqual(committed, 1);
        assert.strictEqual(rolledBack, 0);
      });
    });
  });
});
