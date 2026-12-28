import { Subscription } from 'egg';

// 每日 03:00 清理所有用户超过 30 天保留期的回收站墓碑（#43）
export default class BillTrashPurge extends Subscription {
  static get schedule() {
    return {
      cron: '0 3 * * *',
      type: 'worker',
    };
  }

  async subscribe() {
    const cleared = await this.ctx.service.bill.purgeExpiredAll();
    this.ctx.logger.info('[BillTrashPurge] daily expired tombstone cleanup done, cleared=%d', cleared);
  }
}
