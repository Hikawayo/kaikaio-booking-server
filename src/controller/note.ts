import { Controller } from 'egg';
import { ApiResponse, Note } from '../types';

const NOTE_CONFLICT_MSG = '笔记已被其他设备修改，请刷新后重试';

interface BaseVersionParseResult {
  provided: boolean;
  invalid: boolean;
  value?: number;
}

// base_version 解析：未提供/null/undefined 不校验；非整数或负数视为非法参数
const parseBaseVersion = (raw: unknown): BaseVersionParseResult => {
  if (raw === undefined || raw === null) {
    return { provided: false, invalid: false };
  }
  if (typeof raw === 'number') {
    if (Number.isSafeInteger(raw) && raw >= 0) {
      return { provided: true, invalid: false, value: raw };
    }
    return { provided: true, invalid: true };
  }
  if (typeof raw === 'string' && /^\d+$/.test(raw)) {
    const n = Number(raw);
    if (Number.isSafeInteger(n)) {
      return { provided: true, invalid: false, value: n };
    }
  }
  return { provided: true, invalid: true };
};

export default class NoteController extends Controller {
  /**
   * @swagger
   * /api/note/list:
   *   get:
   *     summary: 获取笔记列表
   *     tags: [Note]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: 成功获取笔记列表
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 code:
   *                   type: integer
   *                   example: 200
   *                 msg:
   *                   type: string
   *                   example: 请求成功
   *                 data:
   *                   type: object
   *                   properties:
   *                     list:
   *                       type: array
   *                       items:
   *                         type: object
   *                         properties:
   *                           id:
   *                             type: integer
   *                           content:
   *                             type: string
   *                           create_time:
   *                             type: integer
   *                           update_time:
   *                             type: integer
   *                           version:
   *                             type: integer
   */
  async list(): Promise<void> {
    const { ctx } = this;
    // 从鉴权中间件获取 user_id
    const user_id = ctx.state.user.userid;
    if (!user_id && user_id !== 0) {
      ctx.body = {
        code: 500,
        msg: '用户id不能为空',
        data: null,
      } as ApiResponse;
      return;
    }
    try {
      const list = await ctx.service.note.list(user_id);
      ctx.body = {
        code: 200,
        msg: '请求成功',
        data: {
          list,
        },
      };
    } catch (error) {
      ctx.body = {
        code: 500,
        msg: '系统错误',
        data: null,
      } as ApiResponse;
    }
  }

  /**
   * @swagger
   * /api/note/add:
   *   post:
   *     summary: 添加笔记
   *     tags: [Note]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - note
   *             properties:
   *               note:
   *                 type: string
   *                 description: 笔记内容
   *     responses:
   *       200:
   *         description: 添加成功
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/ApiResponse'
   */
  async add(): Promise<void> {
    const { ctx } = this;
    const { note } = ctx.request.body as { note: string };

    if (!note) {
      ctx.body = {
        code: 400,
        msg: '参数错误',
        data: null,
      } as ApiResponse;
      return;
    }

    try {
      const user_id = ctx.state.user.userid;
      if (!user_id && user_id !== 0) {
        ctx.body = {
          code: 500,
          msg: '用户id不能为空',
          data: null,
        } as ApiResponse;
        return;
      }
      const now = new Date().getTime();
      const result = await ctx.service.note.add({
        content: note,
        create_time: now,
        update_time: now,
        user_id,
      });
      if (!result) throw new Error();
      ctx.body = {
        code: 200,
        msg: '请求成功',
        data: {
          id: result.insertId,
          version: 0,
          create_time: now,
          update_time: now,
        },
      } as ApiResponse;
    } catch (error) {
      ctx.body = {
        code: 500,
        msg: '系统错误',
        data: null,
      } as ApiResponse;
    }
  }

  /**
   * @swagger
   * /api/note/delete:
   *   post:
   *     summary: 删除笔记
   *     tags: [Note]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - id
   *             properties:
   *               id:
   *                 type: integer
   *                 description: 笔记ID
   *               base_version:
   *                 type: integer
   *                 description: 乐观锁基准版本（可选；冲突返回业务码 409，data 为 { current: 笔记详情 }）
   *     responses:
   *       200:
   *         description: 删除成功
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/ApiResponse'
   *       409:
   *         description: 笔记版本冲突，已被其他设备修改（业务码 409），data 为 { current: 笔记详情 }
   */
  async delete(): Promise<void> {
    const { ctx } = this;
    const { id } = ctx.request.body as { id: number };
    const baseVersionResult = parseBaseVersion((ctx.request.body as any).base_version);

    if (!id || baseVersionResult.invalid) {
      ctx.body = {
        code: 400,
        msg: '参数错误',
        data: null,
      } as ApiResponse;
      return;
    }

    try {
      const user_id = ctx.state.user.userid;
      if (!user_id && user_id !== 0) {
        ctx.body = {
          code: 500,
          msg: '用户id不能为空',
          data: null,
        } as ApiResponse;
        return;
      }
      const result = await ctx.service.note.delete(
        id,
        user_id,
        baseVersionResult.provided ? baseVersionResult.value : undefined
      );
      if (result === null) {
        ctx.body = {
          code: 500,
          msg: '系统错误',
          data: null,
        } as ApiResponse;
        return;
      }
      if ('status' in result) {
        if (result.status === 'conflict') {
          ctx.body = {
            code: 409,
            msg: NOTE_CONFLICT_MSG,
            data: { current: result.current },
          } as ApiResponse;
          return;
        }
        if (result.status === 'not_found') {
          ctx.body = {
            code: 404,
            msg: '记录不存在或无权删除',
            data: null,
          } as ApiResponse;
          return;
        }
      }
      if (result.affectedRows === 0) {
        ctx.body = {
          code: 404,
          msg: '记录不存在或无权删除',
          data: null,
        } as ApiResponse;
        return;
      }
      ctx.body = {
        code: 200,
        msg: '请求成功',
        data: null,
      } as ApiResponse;
    } catch (error) {
      ctx.body = {
        code: 500,
        msg: '系统错误',
        data: null,
      } as ApiResponse;
    }
  }

  /**
   * @swagger
   * /api/note/update:
   *   post:
   *     summary: 更新笔记
   *     tags: [Note]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - id
   *               - note
   *             properties:
   *               id:
   *                 type: integer
   *                 description: 笔记ID
   *               note:
   *                 type: string
   *                 description: 笔记内容
   *               base_version:
   *                 type: integer
   *                 description: 乐观锁基准版本（可选；未传不校验；冲突返回业务码 409，data 为 { current: 笔记详情 }）
   *     responses:
   *       200:
   *         description: 更新成功
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/ApiResponse'
   *       409:
   *         description: 笔记版本冲突，已被其他设备修改（业务码 409），data 为 { current: 笔记详情 }
   */
  async update(): Promise<void> {
    const { ctx } = this;
    const { id, note } = ctx.request.body as { id: number; note: string };
    const baseVersionResult = parseBaseVersion((ctx.request.body as any).base_version);

    if (!id || baseVersionResult.invalid) {
      ctx.body = {
        code: 400,
        msg: '参数错误',
        data: null,
      } as ApiResponse;
      return;
    }

    try {
      const user_id = ctx.state.user.userid;
      if (!user_id && user_id !== 0) {
        ctx.body = {
          code: 500,
          msg: '用户id不能为空',
          data: null,
        } as ApiResponse;
        return;
      }
      const updateTime = new Date().getTime();
      const params: Note = { id, content: note, update_time: updateTime, user_id };
      if (baseVersionResult.provided) params.version = baseVersionResult.value;
      const result = await ctx.service.note.update(params);
      if (result === null) {
        ctx.body = {
          code: 500,
          msg: '系统错误',
          data: null,
        } as ApiResponse;
        return;
      }
      if ('status' in result) {
        if (result.status === 'conflict') {
          ctx.body = {
            code: 409,
            msg: NOTE_CONFLICT_MSG,
            data: { current: result.current },
          } as ApiResponse;
          return;
        }
        if (result.status === 'not_found') {
          ctx.body = {
            code: 404,
            msg: '记录不存在或无权修改',
            data: null,
          } as ApiResponse;
          return;
        }
      }
      if (result.affectedRows === 0) {
        ctx.body = {
          code: 404,
          msg: '记录不存在或无权修改',
          data: null,
        } as ApiResponse;
        return;
      }
      ctx.body = {
        code: 200,
        msg: '请求成功',
        data: {
          id,
          update_time: updateTime,
          ...(baseVersionResult.provided ? { version: baseVersionResult.value! + 1 } : {}),
        },
      } as ApiResponse;
    } catch (error) {
      ctx.body = {
        code: 500,
        msg: '系统错误',
        data: null,
      } as ApiResponse;
    }
  }
}
