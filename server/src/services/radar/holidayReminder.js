import { logger } from '../../utils/logger.js';
import { getMarketHolidayAlerts, refreshHolidaysAndTyphoon } from '../../utils/helpers.js';
import { sendHTML } from '../notify/telegram.js';
import { LINE_CHANNEL_ID } from '../../config/index.js';
import { getSetting, setSetting } from '../../db/database.js';

/**
 * 休市前一天 23:00 專用提醒（不再塞進 14:05 盤後推播）
 * - 明日台股國定假日／連假休市
 * - 明日進入週末
 *  - 美股節日休市預告
 * - 新聞宣布的颱風／臨時休市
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

  // 23:00 前強制刷新 TWSE + 掃新聞，避免颱風假還沒進年曆
  try {
    await refreshHolidaysAndTyphoon();
  } catch (e) {
    logger.warn('HolidayReminder', '刷新休市／颱風假失敗: ' + e.message);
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

<code>明日若休市，08:40／14:05 戰報會暫停；下個交易日開盤再繼續追。</code>`;

  const ok = await sendHTML(html);
  logger.info('HolidayReminder', `23:00 休市提醒發送結果: ${ok ? '成功' : '失敗'}（${alerts?.length || 0} 則）`);
  return ok ? 'sent' : 'fail';
};

/**
 * 盤中／傍晚定時掃新聞：一旦宣布「明日颱風假」立刻推一次，不必等到 23:00
 * @returns {'sent'|'skip'|'fail'}
 */
export const runTyphoonHolidayWatch = async () => {
  const hasTarget = LINE_CHANNEL_ID || process.env.LINE_CHANNEL_ID || process.env.LINE_CHANNEL_ACCESS_TOKEN || (process.env.ENABLE_TELEGRAM === 'true' && process.env.TELEGRAM_CHAT_ID);
  if (!hasTarget) return 'fail';

  let result;
  try {
    result = await refreshHolidaysAndTyphoon();
  } catch (e) {
    logger.warn('HolidayReminder', '颱風假監看失敗: ' + e.message);
    return 'fail';
  }

  if (!result?.newlyMarked || !result.typhoon) {
    return 'skip';
  }

  const { dateStr, name, title } = result.typhoon;
  const dedupeKey = `SENT_TYPHOON_${dateStr}`;
  const already = await getSetting(dedupeKey);
  if (already) {
    logger.info('HolidayReminder', `颱風假 ${dateStr} 已推過，跳過`);
    return 'skip';
  }

  const today = new Date().toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei' });
  const html = `🌀 <b>財神熊｜臨時休市快訊 — ${today}</b>

偵測到新聞宣布「${name}」（${dateStr}）

📰 ${title}

<code>當日 08:40／14:05 戰報會自動暫停；恢復開盤再繼續追。</code>`;

  const ok = await sendHTML(html);
  if (ok) await setSetting(dedupeKey, '1');
  logger.info('HolidayReminder', `颱風假快訊發送結果: ${ok ? '成功' : '失敗'}（${dateStr}）`);
  return ok ? 'sent' : 'fail';
};
