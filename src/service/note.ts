import { Service } from 'egg';
import { Note, MysqlResult } from '../types';

export interface NoteUpdateConflict {
  status: 'conflict';
  current: Note;
}

export interface NoteUpdateNotFound {
  status: 'not_found';
}

export type NoteUpdateResult = MysqlResult | NoteUpdateConflict | NoteUpdateNotFound;

const normalizeNoteRow = (row: any): any => ({
  ...row,
  version: row.version !== undefined ? Number(row.version) || 0 : 0,
});

export default class NoteService extends Service {
  private checkDatabase(): boolean {
    if (!this.app.mysql) {
      this.logger.warn('Database is disabled');
      return false;
    }
    return true;
  }

  // 获取笔记列表
  async list(id: string | number): Promise<Note[] | null> {
    if (!this.checkDatabase()) return null;
    const { app } = this;
    const QUERY_STR = 'id, content, create_time, update_time, version';
    const sql = 'SELECT ' + QUERY_STR + ' FROM note WHERE user_id = ? ORDER BY create_time DESC';
    try {
      const result = await app.mysql.query(sql, [ id ]);
      const rows = result as any[];
      return rows.map((row: any) => normalizeNoteRow(row));
    } catch (error: any) {
      this.logger.error(error);
      throw error;
    }
  }

  // 新增笔记
  async add(params: Omit<Note, 'id'>): Promise<MysqlResult | null> {
    if (!this.checkDatabase()) return null;
    const { app } = this;
    try {
      const result = await app.mysql.insert('note', params);
      return result;
    } catch (error: any) {
      this.logger.error(error);
      return null;
    }
  }

  // 删除笔记
  async delete(id: number, user_id: string | number, base_version?: number): Promise<MysqlResult | NoteUpdateConflict | NoteUpdateNotFound | null> {
    if (!this.checkDatabase()) return null;
    const { app } = this;
    const hasBaseVersion = base_version !== undefined && base_version !== null;
    try {
      if (!hasBaseVersion) {
        const result = await app.mysql.delete('note', {
          id,
          user_id,
        });
        return result;
      }
      const result: any = await app.mysql.query(
        'DELETE FROM note WHERE id = ? AND user_id = ? AND version = ?',
        [ id, user_id, base_version ]
      );
      if (result.affectedRows > 0) {
        return result;
      }

      // 带 base_version 且 affectedRows === 0：回查当前行区分冲突与不存在
      const rows: any[] = await app.mysql.query(
        'SELECT id, content, create_time, update_time, version FROM note WHERE id = ? AND user_id = ? LIMIT 1',
        [ id, user_id ]
      );
      if (!rows || rows.length === 0) {
        return { status: 'not_found' };
      }
      return { status: 'conflict', current: normalizeNoteRow(rows[0]) };
    } catch (error: any) {
      this.logger.error(error);
      return null;
    }
  }

  // 修改
  async update(params: Note): Promise<NoteUpdateResult | null> {
    if (!this.checkDatabase()) return null;
    const { app } = this;
    const hasBaseVersion = params.version !== undefined && params.version !== null;
    try {
      // 字段名硬编码，值全部走 ? 占位符
      const setClauses: string[] = [ 'content = ?' ];
      const values: any[] = [ params.content ];
      if (params.update_time !== undefined) {
        setClauses.push('update_time = ?');
        values.push(params.update_time);
      }
      setClauses.push('version = version + 1');

      const whereSql = hasBaseVersion
        ? 'WHERE id = ? AND user_id = ? AND version = ?'
        : 'WHERE id = ? AND user_id = ?';
      const sql = `UPDATE note SET ${setClauses.join(', ')} ${whereSql}`;
      const queryParams: any[] = hasBaseVersion
        ? [ ...values, params.id, params.user_id, params.version ]
        : [ ...values, params.id, params.user_id ];

      const result: any = await app.mysql.query(sql, queryParams);
      if (result.affectedRows > 0) {
        return result;
      }

      // affectedRows === 0
      if (!hasBaseVersion) {
        return result;
      }

      // 带 base_version：查当前行区分冲突与不存在
      const currentRows: any[] = await app.mysql.query(
        'SELECT id, content, create_time, update_time, version FROM note WHERE id = ? AND user_id = ? LIMIT 1',
        [ params.id, params.user_id ]
      );
      if (!currentRows || currentRows.length === 0) {
        return { status: 'not_found' };
      }
      return { status: 'conflict', current: normalizeNoteRow(currentRows[0]) };
    } catch (error: any) {
      this.logger.error(error);
      // 数据库异常向上抛，由 controller 统一回 500；仅 affectedRows === 0 表示未命中（404）或冲突
      throw error;
    }
  }
}
