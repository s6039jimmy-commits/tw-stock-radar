import { logger } from '../../utils/logger.js';
import { getMarketHolidayAlerts } from '../../utils/helpers.js';
import { sendHTML } from '../notify/telegram.js';
import { LINE_CHANNEL_ID } from '../../config/index.js';

/**
 * 休市前一天 23:00 專用提醒（不再塞進 14:05 盤後推播）
 * - 明日台股國定假日／連假休市
 * - 明日進入週末
 * - 美股節日休市預告
 */
/**
 * @returns {'sent'|'skip'|'fail'}
 */
export const runHolidayReminder = async (force = false) => {
  const hasTarget = LINE_CHANNEL_ID || process.env.LINE_CHANNEL_ID || process.env.LINE_CHANNEL_ACCESS_TOKEN || (process.env.ENABLE_TELEGRAM === 'true' && process.env.TELEGRAM_CHAT_ID);
  if (!hasTarget) {
    logger.warn('HolidayReminder', '未設定推播目標，跳過 23:00 休市提醒');
    return 'fail';
  }

  const alerts = getMarketHolidayAlerts();
  if (!force && (!alerts || alerts.length === 0)) {
    logger.info('HolidayReminder', '明日無休市／週末／美股節日，23:00 不推播');
    return 'skip';
  }

  const today = new Date().toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei' });
  const body = (alerts && alerts.length > 0)
    ? alerts.join('\n\n')
    : '（測試）目前沒有偵測到明日休市項目。';

  const html = `🌙 <b>財神熊｜休市前提醒 — ${today} 23:00</b>

${body}

<code>明天若休市，08:40／14:05 戰報會暫停；恢復開盤再繼續追。</code>`;

  const ok = await sendHTML(html);
  logger.info('HolidayReminder', `23:00 休市提醒發送結果: ${ok ? '成功' : '失敗'}（${alerts?.length || 0} 則）`);
  return ok ? 'sent' : 'fail';
};
