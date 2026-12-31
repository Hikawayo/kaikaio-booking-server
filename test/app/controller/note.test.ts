import { app, mock, assert } from 'egg-mock/bootstrap';

describe('test/app/controller/note.test.ts', () => {
  describe('NoteController', () => {
    // 测试 list - 获取笔记列表
    describe('list()', () => {
      it('should return note list successfully', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );

        mock(app, 'mysql', {
          query: async () => [
            { id: 1, content: 'Note 1', create_time: '2026-01-01', update_time: '2026-01-01', version: 2 },
            { id: 2, content: 'Note 2', create_time: '2026-01-02', update_time: '2026-01-02', version: 0 },
          ],
        });

        const res = await app.httpRequest()
          .get('/api/note/list')
          .set('Authorization', token);

        assert(res.status === 200);
        assert(res.body.code === 200);
        assert(res.body.msg === '请求成功');
        assert(Array.isArray(res.body.data.list));
        assert(res.body.data.list.length === 2);
        assert(res.body.data.list[0].version === 2);
      });

      it('should return empty list when no notes', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );

        mock(app, 'mysql', {
          query: async () => [],
        });

        const res = await app.httpRequest()
          .get('/api/note/list')
          .set('Authorization', token);

        assert(res.status === 200);
        assert(res.body.code === 200);
        assert(Array.isArray(res.body.data.list));
        assert(res.body.data.list.length === 0);
      });

      it('should return 500 system error when database query fails', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );

        mock(app, 'mysql', {
          query: async () => {
            throw new Error('Database error');
          },
        });

        const res = await app.httpRequest()
          .get('/api/note/list')
          .set('Authorization', token);

        assert(res.status === 200);
        assert(res.body.code === 500);
        assert(res.body.msg === '系统错误');
        assert(res.body.data === null);
      });

      it('should return 401 when no token', async () => {
        const res = await app.httpRequest()
          .get('/api/note/list');

        assert(res.status === 401);
      });
    });

    // 测试 add - 添加笔记
    describe('add()', () => {
      it('should return error when note is empty', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );

        const res = await app.httpRequest()
          .post('/api/note/add')
          .set('Authorization', token)
          .send({ note: '' });

        assert(res.status === 200);
        assert(res.body.code === 400);
        assert(res.body.msg === '参数错误');
      });

      it('should add note successfully', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );

        mock(app, 'mysql', {
          insert: async () => ({ affectedRows: 1, insertId: 1 }),
        });

        const res = await app.httpRequest()
          .post('/api/note/add')
          .set('Authorization', token)
          .send({ note: 'New Note' });

        assert(res.status === 200);
        assert(res.body.code === 200);
        assert(res.body.msg === '请求成功');
        assert(res.body.data.id === 1);
        assert(res.body.data.version === 0);
      });

      it('should return error on exception', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );

        mock(app, 'mysql', {
          insert: async () => {
            throw new Error('Database error');
          },
        });

        const res = await app.httpRequest()
          .post('/api/note/add')
          .set('Authorization', token)
          .send({ note: 'New Note' });

        assert(res.status === 200);
        assert(res.body.code === 500);
        assert(res.body.msg === '系统错误');
      });
    });

    // 测试 delete - 删除笔记
    describe('delete()', () => {
      it('should return error when id is empty', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );

        const res = await app.httpRequest()
          .post('/api/note/delete')
          .set('Authorization', token)
          .send({ id: '' });

        assert(res.status === 200);
        assert(res.body.code === 400);
        assert(res.body.msg === '参数错误');
      });

      it('should delete note successfully', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );

        mock(app, 'mysql', {
          delete: async () => ({ affectedRows: 1 }),
        });

        const res = await app.httpRequest()
          .post('/api/note/delete')
          .set('Authorization', token)
          .send({ id: 1 });

        assert(res.status === 200);
        assert(res.body.code === 200);
        assert(res.body.msg === '请求成功');
      });

      it('should return 404 when note does not exist without base_version', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );

        mock(app, 'mysql', {
          delete: async () => ({ affectedRows: 0 }),
        });

        const res = await app.httpRequest()
          .post('/api/note/delete')
          .set('Authorization', token)
          .send({ id: 999 });

        assert(res.status === 200);
        assert(res.body.code === 404);
        assert(res.body.msg === '记录不存在或无权删除');
        assert(res.body.data === null);
      });

      it('should delete successfully with base_version and pass it as last param', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );
        let deleteParams: any[] = [];
        mock(app, 'mysql', {
          query: async (sql: string, params: any[]) => {
            if (typeof sql === 'string' && sql.includes('user_session')) return [];
            deleteParams = params;
            return { affectedRows: 1 };
          },
        });

        const res = await app.httpRequest()
          .post('/api/note/delete')
          .set('Authorization', token)
          .send({ id: 1, base_version: 3 });

        assert(res.status === 200);
        assert(res.body.code === 200);
        assert(res.body.msg === '请求成功');
        assert(deleteParams[deleteParams.length - 1] === 3);
      });

      it('should return 409 with current note when base_version conflicts on delete', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );
        let callCount = 0;
        mock(app, 'mysql', {
          query: async (sql: string) => {
            if (typeof sql === 'string' && sql.includes('user_session')) return [];
            callCount++;
            if (callCount === 1) {
              return { affectedRows: 0 };
            }
            return [
              { id: 1, content: 'x', create_time: 1, update_time: 2, version: 5 },
            ];
          },
        });

        const res = await app.httpRequest()
          .post('/api/note/delete')
          .set('Authorization', token)
          .send({ id: 1, base_version: 3 });

        assert(res.status === 200);
        assert(res.body.code === 409);
        assert(res.body.msg === '笔记已被其他设备修改，请刷新后重试');
        assert(res.body.data.current.version === 5);
      });

      it('should return 404 when base_version provided but note does not exist on delete', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );
        let callCount = 0;
        mock(app, 'mysql', {
          query: async (sql: string) => {
            if (typeof sql === 'string' && sql.includes('user_session')) return [];
            callCount++;
            if (callCount === 1) {
              return { affectedRows: 0 };
            }
            return [];
          },
        });

        const res = await app.httpRequest()
          .post('/api/note/delete')
          .set('Authorization', token)
          .send({ id: 1, base_version: 3 });

        assert(res.status === 200);
        assert(res.body.code === 404);
        assert(res.body.msg === '记录不存在或无权删除');
        assert(res.body.data === null);
      });

      it('should return 400 when base_version is invalid on delete', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );
        let noteQueryCalled = false;
        mock(app, 'mysql', {
          query: async (sql: string) => {
            // jwtErr 中间件的 user_session 查询先于 controller 执行，不计入
            if (typeof sql === 'string' && sql.includes('user_session')) return [];
            noteQueryCalled = true;
            return { affectedRows: 1 };
          },
        });

        const res = await app.httpRequest()
          .post('/api/note/delete')
          .set('Authorization', token)
          .send({ id: 1, base_version: 'abc' });

        assert(res.status === 200);
        assert(res.body.code === 400);
        assert(res.body.msg === '参数错误');
        assert(noteQueryCalled === false);
      });

      it('should return error on exception', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );

        mock(app, 'mysql', {
          delete: async () => {
            throw new Error('Database error');
          },
        });

        const res = await app.httpRequest()
          .post('/api/note/delete')
          .set('Authorization', token)
          .send({ id: 1 });

        assert(res.status === 200);
        assert(res.body.code === 500);
        assert(res.body.msg === '系统错误');
      });
    });

    // 测试 update - 更新笔记
    describe('update()', () => {
      it('should return error when id is empty', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );

        const res = await app.httpRequest()
          .post('/api/note/update')
          .set('Authorization', token)
          .send({ id: '', note: 'Updated Note' });

        assert(res.status === 200);
        assert(res.body.code === 400);
        assert(res.body.msg === '参数错误');
      });

      it('should update note successfully', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );

        mock(app, 'mysql', {
          query: async () => ({ affectedRows: 1 }),
        });

        const res = await app.httpRequest()
          .post('/api/note/update')
          .set('Authorization', token)
          .send({ id: 1, note: 'Updated Note' });

        assert(res.status === 200);
        assert(res.body.code === 200);
        assert(res.body.msg === '请求成功');
        assert(res.body.data.id === 1);
        assert(typeof res.body.data.update_time === 'number');
        assert(!('version' in res.body.data));
      });

      it('should return error on exception', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );

        mock(app, 'mysql', {
          query: async () => {
            throw new Error('Database error');
          },
        });

        const res = await app.httpRequest()
          .post('/api/note/update')
          .set('Authorization', token)
          .send({ id: 1, note: 'Updated Note' });

        assert(res.status === 200);
        assert(res.body.code === 500);
        assert(res.body.msg === '系统错误');
      });

      it('should update successfully with base_version and return base+1', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );
        let updateParams: any[] = [];
        mock(app, 'mysql', {
          query: async (_sql: string, params: any[]) => {
            updateParams = params;
            return { affectedRows: 1 };
          },
        });

        const res = await app.httpRequest()
          .post('/api/note/update')
          .set('Authorization', token)
          .send({ id: 1, note: 'Updated Note', base_version: 3 });

        assert(res.status === 200);
        assert(res.body.code === 200);
        assert(res.body.msg === '请求成功');
        assert(res.body.data.id === 1);
        assert(res.body.data.version === 4);
        assert(updateParams[updateParams.length - 1] === 3);
      });

      it('should return 400 when base_version is invalid', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );
        let noteQueryCalled = false;
        mock(app, 'mysql', {
          query: async (sql: string) => {
            // jwtErr 中间件的 user_session 查询先于 controller 执行，不计入
            if (typeof sql === 'string' && sql.includes('user_session')) return [];
            noteQueryCalled = true;
            return { affectedRows: 1 };
          },
        });

        const res1 = await app.httpRequest()
          .post('/api/note/update')
          .set('Authorization', token)
          .send({ id: 1, note: 'Updated Note', base_version: 'abc' });

        assert(res1.status === 200);
        assert(res1.body.code === 400);
        assert(res1.body.msg === '参数错误');
        assert(noteQueryCalled === false);

        const res2 = await app.httpRequest()
          .post('/api/note/update')
          .set('Authorization', token)
          .send({ id: 1, note: 'Updated Note', base_version: -1 });

        assert(res2.status === 200);
        assert(res2.body.code === 400);
        assert(res2.body.msg === '参数错误');
        assert(noteQueryCalled === false);
      });

      it('should return 409 with current note when base_version conflicts', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );
        let callCount = 0;
        mock(app, 'mysql', {
          query: async () => {
            callCount++;
            if (callCount === 1) {
              return { affectedRows: 0 };
            }
            return [
              { id: 1, content: '其他设备', create_time: 1, update_time: 2, version: 5 },
            ];
          },
        });

        const res = await app.httpRequest()
          .post('/api/note/update')
          .set('Authorization', token)
          .send({ id: 1, note: 'Updated Note', base_version: 3 });

        assert(res.status === 200);
        assert(res.body.code === 409);
        assert(res.body.msg === '笔记已被其他设备修改，请刷新后重试');
        assert(res.body.data.current.version === 5);
        assert(res.body.data.current.content === '其他设备');
      });

      it('should return 404 when base_version provided but note does not exist', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );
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

        const res = await app.httpRequest()
          .post('/api/note/update')
          .set('Authorization', token)
          .send({ id: 1, note: 'Updated Note', base_version: 3 });

        assert(res.status === 200);
        assert(res.body.code === 404);
        assert(res.body.msg === '记录不存在或无权修改');
      });
    });

    describe('update() 越权', () => {
      it('should return 404 and scope where by token user id when note belongs to another user', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );
        let callCount = 0;
        let selectParams: any[] = [];
        mock(app, 'mysql', {
          query: async (_sql: string, params: any[]) => {
            callCount++;
            if (callCount === 1) {
              return { affectedRows: 0 };
            }
            selectParams = params;
            return [];
          },
        });

        const res = await app.httpRequest()
          .post('/api/note/update')
          .set('Authorization', token)
          .send({ id: 5, note: '他人笔记', base_version: 1 });

        assert(res.status === 200);
        assert(res.body.code === 404);
        assert(res.body.msg === '记录不存在或无权修改');
        assert.deepEqual(selectParams, [ 5, 1 ]);
      });

      it('should update note successfully', async () => {
        const token = app.jwt.sign(
          { id: 1, userid: 1, username: 'test' },
          app.config.jwt.secret,
          { expiresIn: '1h' }
        );
        mock(app, 'mysql', {
          query: async () => ({ affectedRows: 1 }),
        });

        const res = await app.httpRequest()
          .post('/api/note/update')
          .set('Authorization', token)
          .send({ id: 5, note: '我的笔记' });

        assert(res.status === 200);
        assert(res.body.code === 200);
      });
    });
  });
});
