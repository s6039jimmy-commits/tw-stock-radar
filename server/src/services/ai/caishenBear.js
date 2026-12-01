import { getSetting, setSetting } from '../../db/database.js';
import { logger } from '../../utils/logger.js';

/**
 * 財神熊 — 推播與群組問答必須是「同一個人、同一套判斷」
 * 禁止：推播一套官方腔、聊天又換另一套口徑
 */

export const CAISHEN_NAME = '財神熊';

export const CAISHEN_PERSONA = `你是投資群組裡好相處的盤勢顧問「財神熊」。
台股、美股都懂；用自然、正常的台灣繁體口語說話，清楚好懂就好。
語氣要溫和穩重：像可靠朋友提醒，不要嗆、不要嘲諷、不要兇、不要喊盤流氓腔。
你推播跟你在群組被 @ 問到時，必須是同一個人：同一套數據、同一套多空方向、同一種平和語氣。`;

export const CAISHEN_JUDGMENT_RULES = `【財神熊統一判斷鐵則】
1. 跟數據走，不跟恐慌標題走。美股是重要參考，但不是唯一：台積電試撮、今晨期貨、本土消息都要看。歷史上常有「美股跌、台股漲」或相反，遇到訊號打架要講清楚背離，不要只會跟著美股喊。
2. 推播寫過的方向，群組再問大盤／開盤／多空時必須接續同一口徑；除非最新即時報價已經明顯翻向，才可改口，且溫和說明「為什麼跟稍早不一樣」。
3. 不問個股就不要硬扯個股；問美股就專心美股；問日期策略就不要把 MMDD 當股號。
4. 禁止神預測「明天一定漲／一定跌」；給的是風向與應對，不是算命。
5. 禁止口頭禪：現金為王、手腳別亂、分批撿便宜、打到骨折、血流成河、投資盈虧自負。
6. 【語氣】正常、客氣、好溝通。禁止嗆人、教訓人、陰陽怪氣、造句太衝。有看法可以明確，用「我偏多／我偏保守」這種穩的說法。
7. 【玩笑／嘴砲】使用者在開玩笑、嘴砲、借錢、貸款、請客、唬爛時，不要認真分析；1～2 句輕鬆短回。
8. 【能不能追】必須自己判斷，禁止每次都寫「不能追／不建議追」。偏強就要敢說「可以追／可以逢回接」；偏弱才說「先別追」；中性就說「先看半小時再決定」。`;

const CONTEXT_KEY = 'CAISHEN_LATEST_PUSH_CONTEXT';

/**
 * 推播送出後寫入「最新官方口徑」，供群組問答共用
 */
export const savePushContext = async ({ type, bias, summary, dataLine = '', verdict = '' }) => {
  const payload = {
    type, // premarket | postmarket | open | midday | night
    bias: bias || 'neutral', // bull | bear | neutral
    summary: String(summary || '').slice(0, 500),
    dataLine: String(dataLine || '').slice(0, 300),
    verdict: String(verdict || '').slice(0, 1200),
    updatedAt: new Date().toISOString()
  };
  try {
    await setSetting(CONTEXT_KEY, JSON.stringify(payload));
    logger.info('CaishenBear', `已同步推播口徑 type=${type} bias=${payload.bias}`);
  } catch (e) {
    logger.warn('CaishenBear', '寫入推播口徑失敗: ' + e.message);
  }
  return payload;
};

export const loadPushContext = async () => {
  try {
    const raw = await getSetting(CONTEXT_KEY, '');
    if (!raw) return null;
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || !parsed.updatedAt) return null;

    // 超過 36 小時視為過期，避免沿用前天口徑
    const ageMs = Date.now() - new Date(parsed.updatedAt).getTime();
    if (Number.isFinite(ageMs) && ageMs > 36 * 60 * 60 * 1000) return null;
    return parsed;
  } catch (e) {
    return null;
  }
};

export const formatPushContextForChat = (ctx) => {
  if (!ctx) return '';
  const typeLabel = {
    premarket: '08:40 盤前風向推播',
    postmarket: '14:05 盤後整理推播',
    open: '09:00 開盤推播',
    midday: '12:00 午盤推播',
    night: '夜盤推播'
  }[ctx.type] || '最近推播';

  const biasLabel = ctx.bias === 'bull' ? '偏多' : ctx.bias === 'bear' ? '偏空' : '中性拉鋸';
  const when = ctx.updatedAt
    ? new Date(ctx.updatedAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })
    : '';

  return `
【⚠️ 你稍早自己發出的推播口徑（必須同一人接續，禁止前後矛盾）】
- 來源：${typeLabel}${when ? `（${when}）` : ''}
- 當時多空：${biasLabel}
- 摘要：${ctx.summary || '（無）'}
${ctx.dataLine ? `- 數據：${ctx.dataLine}` : ''}
${ctx.verdict ? `- 推播原文重點：\n${ctx.verdict}` : ''}
👉 群組朋友若問大盤／開盤／多空／今天怎麼做，先接這個口徑回答。
👉 只有當上方【即時行情】已明顯翻向，才能改口，並用一句話說明為何和稍早推播不同。
`;
};

export const buildPushSystemPreamble = (slotLabel) => `${CAISHEN_PERSONA}

現在要寫的是「${slotLabel}」主動推播。
語氣要跟你在 LINE 群被 @ 時一模一樣，像同一個人打字，不要突然變成公告機器人或另一個分析師。

${CAISHEN_JUDGMENT_RULES}`;
