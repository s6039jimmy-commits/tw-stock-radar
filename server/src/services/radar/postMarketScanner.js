import { logger } from '../../utils/logger.js';
import { getQuote } from '../fugle/marketData.js';
import { fetchTopHeadlines } from '../news/cnyesNews.js';
import { sendHTML } from '../notify/telegram.js';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { isTradingDay } from '../../utils/helpers.js';
import { LINE_CHANNEL_ID } from '../../config/index.js';
import { buildPushSystemPreamble, savePushContext } from '../ai/caishenBear.js';
import YahooFinance from 'yahoo-finance2';

const yahooFinance = new YahooFinance({ suppressNotices: ['yahooSurvey'] });

function usChangePct(quote) {
  if (!quote) return 0;
  for (const raw of [quote.postMarketChangePercent, quote.preMarketChangePercent, quote.regularMarketChangePercent]) {
    if (raw === undefined || raw === null || Number.isNaN(parseFloat(raw))) continue;
    return parseFloat(raw);
  }
  return 0;
}

function fmtPct(v) {
  const n = parseFloat(v) || 0;
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;
}

/**
 * 14:05 時間口徑：
 * - 平常日、明日開盤 → 「明日」
 * - 週五 → 「下周／下週一」
 * - 平日但明日國定假日／颱風假／連假 → 「下個交易日」（禁止再講明日）
 */
export const getPostSessionLabels = () => {
  const tw = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Taipei' }));
  const tomorrow = new Date(tw);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const isFriday = tw.getDay() === 5;
  const tomorrowClosed = !isTradingDay(tomorrow); // 週末、國定假日、颱風假
  const skipTomorrow = isFriday || tomorrowClosed;

  if (isFriday) {
    return {
      isFriday: true,
      skipTomorrow: true,
      observeLabel: '下周觀察',
      actionLabel: '下周應對',
      titleSuffix: '盤後整理／下周觀察',
      nextOpen: '下週一開盤',
      horizonWord: '下周',
      banReason: '今天是週五，台股週末休市'
    };
  }
  if (tomorrowClosed) {
    return {
      isFriday: false,
      skipTomorrow: true,
      observeLabel: '下個交易日觀察',
      actionLabel: '下個交易日應對',
      titleSuffix: '盤後整理／下個交易日觀察',
      nextOpen: '下個交易日開盤',
      horizonWord: '下個交易日',
      banReason: '明日台股休市（國定假日／連假／颱風假）'
    };
  }
  return {
    isFriday: false,
    skipTomorrow: false,
    observeLabel: '明日觀察',
    actionLabel: '明日應對',
    titleSuffix: '盤後整理／明日觀察',
    nextOpen: '明天開盤',
    horizonWord: '明日',
    banReason: ''
  };
};

/**
 * 14:05：以「今日台股收盤」為主，美股／期貨只當後續觀察參考（可背離）
 */
function buildPostBias({ tseChange, tsmcChange, change6208, soxChange, tsmChange, nqChange }, session = getPostSessionLabels()) {
  const tw = parseFloat(tseChange) || 0;
  const tsmc = parseFloat(tsmcChange) || 0;
  const etf = parseFloat(change6208) || 0;
  const sox = parseFloat(soxChange) || 0;
  const tsm = parseFloat(tsmChange) || 0;
  const nq = parseFloat(nqChange) || 0;

  const twScore =
    (tw >= 0.5 ? 2 : tw <= -0.5 ? -2 : tw > 0 ? 1 : tw < 0 ? -1 : 0) +
    (tsmc >= 0.5 ? 1 : tsmc <= -0.5 ? -1 : 0) +
    (etf >= 0.4 ? 1 : etf <= -0.4 ? -1 : 0);

  // 外盤僅作參考，權重低於台股今日結構
  const usScore =
    (sox >= 0.3 ? 1 : sox <= -0.3 ? -1 : 0) +
    (tsm >= 0.3 ? 1 : tsm <= -0.3 ? -1 : 0) +
    (nq >= 0.25 ? 1 : nq <= -0.25 ? -1 : 0);

  const score = twScore * 2 + usScore;
  const twGreen = tw > 0;
  const twRed = tw < 0;
  const usGreen = sox > 0 && tsm > 0;
  const usRed = sox < 0 && tsm < 0;
  const divergeTwUpUsDown = twGreen && usRed;
  const divergeTwDownUsUp = twRed && usGreen;
  const next = session.nextOpen;

  let bias = 'neutral';
  let note = '';

  if (divergeTwUpUsDown) {
    bias = tw >= 0.5 ? 'bull' : 'neutral';
    note = `今日台股偏強、外盤偏弱，屬常見背離；${next}先看台股自身能否續強，不要死跟美股。`;
  } else if (divergeTwDownUsUp) {
    bias = tw <= -0.5 ? 'bear' : 'neutral';
    note = `今日台股偏弱、外盤偏強，${session.horizonWord}也不要只因美股紅就無腦看多。`;
  } else if (score >= 4 || (twScore >= 2 && usScore >= 0)) {
    bias = 'bull';
  } else if (score <= -4 || (twScore <= -2 && usScore <= 0)) {
    bias = 'bear';
  }

  return { bias, score, note, divergeTwUpUsDown, divergeTwDownUsUp, twScore, usScore };
}

function chaseCallForPost(bias, tseChange, score, session = getPostSessionLabels()) {
  const tw = parseFloat(tseChange) || 0;
  const next = session.nextOpen;
  if (bias === 'bull') {
    if (tw >= 1.0 || score >= 6) {
      return {
        chase: `【可以追】— 今日結構夠強，${next}開穩就可偏多接；強勢股／006208 可跟。`,
        action: `【偏多操作／可接可加】— ${next}站穩今日收盤附近就能做；不必每次都喊不能追。`
      };
    }
    return {
      chase: '【可以逢回接】— 偏多但不必殺進去追高，拉回就接。',
      action: '【偏多續抱，逢回加】— 方向偏多就要敢給動作，不是只會說不能追。'
    };
  }
  if (bias === 'bear') {
    if (tw <= -1.0 || score <= -6) {
      return {
        chase: '【不能追】— 今日偏弱，先別接刀。',
        action: '【先防禦／減碼或空手】— 等止跌訊號再談進場。'
      };
    }
    return {
      chase: '【先別追】— 結構偏弱，等稳住再决定。',
      action: '【防守為主】— 有持股先看守不守得住；空手先等。'
    };
  }
  return {
    chase: `【先看半小時再決定】— 今天沒一邊倒，${next}後看量價再選邊。`,
    action: '【有持股續抱，空手等方向】— 中性就等，不是預設不能追。'
  };
}

function generatePostMarketRuleBased(ctx, session = getPostSessionLabels()) {
  const {
    tseClose, tseChange, tsePointsStr, price56, change56, price6208, change6208,
    tsmcChange, soxChange, tsmChange, nqChange, topNewsTitle
  } = ctx;
  const { bias, note, score } = buildPostBias(ctx, session);
  const { chase, action } = chaseCallForPost(bias, tseChange, score, session);
  const newsBit = topNewsTitle ? `今天消息面也在看「${topNewsTitle}」。` : '';
  const dataBit = `加權 ${tseClose}（${tsePointsStr}／${fmtPct(tseChange)}%）、006208 ${fmtPct(change6208)}%、0056 ${fmtPct(change56)}%、2330 ${fmtPct(tsmcChange)}%；外盤參考費半 ${fmtPct(soxChange)}%、TSM ${fmtPct(tsmChange)}%、NQ ${fmtPct(nqChange)}%`;

  if (bias === 'bull') {
    return [
      `• 今日結構／${session.observeLabel}：【震盪偏多】`,
      `• 今天漲跌核心原因：${dataBit}。台股今日結構偏多。${note || ''}${newsBit}`,
      `• 0056 / 006208 現況：006208 ${fmtPct(change6208)}%，0056 ${fmtPct(change56)}%。`,
      `• 能不能追：${chase}`,
      `• ${session.actionLabel}：${action}`
    ].join('\n');
  }

  if (bias === 'bear') {
    return [
      `• 今日結構／${session.observeLabel}：【震盪偏空】`,
      `• 今天漲跌核心原因：${dataBit}。台股今日結構偏弱。${note || ''}${newsBit}`,
      `• 0056 / 006208 現況：006208 ${fmtPct(change6208)}%，0056 ${fmtPct(change56)}%。`,
      `• 能不能追：${chase}`,
      `• ${session.actionLabel}：${action}`
    ].join('\n');
  }

  return [
    `• 今日結構／${session.observeLabel}：【高檔震盪／多空拉鋸】`,
    `• 今天漲跌核心原因：${dataBit}。方向還沒一邊倒。${note || ''}${newsBit}`,
    `• 0056 / 006208 現況：006208 ${fmtPct(change6208)}%，0056 ${fmtPct(change56)}%。`,
    `• 能不能追：${chase}`,
    `• ${session.actionLabel}：${action}`
  ].join('\n');
}

function sanitizePostVerdict(text, bias, session = getPostSessionLabels()) {
  if (!text) return text;
  if (session.skipTomorrow && /(明天|明日)/.test(text)) {
    logger.warn('PostMarket', `明日休市口徑下仍出現明天／明日（${session.banReason || 'skipTomorrow'}），改採規則引擎`);
    return null;
  }
  if (bias === 'bull' && /(明天一定跌|全面崩盤|趕快砍光|空方全面殺盤)/.test(text)) {
    logger.warn('PostMarket', 'AI 在偏多結構下過度唱空，改採規則引擎');
    return null;
  }
  // 偏多時還只会写「不能追／不建議追」＝沒判斷，退回規則引擎
  if (bias === 'bull' && /能不能追[：:].*(不能追|不建議追|先別追|不可追)/.test(text) && !/(可以追|可以逢回|可接|可加)/.test(text)) {
    logger.warn('PostMarket', 'AI 偏多卻仍寫不能追，改採規則引擎');
    return null;
  }
  if (bias === 'bear' && /(明天一定漲|開高衝鋒|全力加倉買進)/.test(text)) {
    logger.warn('PostMarket', 'AI 在偏空結構下過度唱多，改採規則引擎');
    return null;
  }
  return text;
}

export const runPostMarketScan = async () => {
  if (!isTradingDay()) {
    logger.info('PostMarket', '🛑 今日為台股休市日／連假，不執行 14:05 推播');
    return false;
  }

  const session = getPostSessionLabels();
  logger.info('PostMarket', `📊 執行 14:05 ${session.titleSuffix}推播...${session.skipTomorrow ? `（${session.banReason}，改講${session.horizonWord}）` : ''}`);

  const hasTarget = LINE_CHANNEL_ID || process.env.LINE_CHANNEL_ID || process.env.LINE_CHANNEL_ACCESS_TOKEN || (process.env.ENABLE_TELEGRAM === 'true' && process.env.TELEGRAM_CHAT_ID);
  if (!hasTarget) {
    logger.warn('PostMarket', '未設定推播目標 (LINE 或 TG)，跳過 14:05 推播');
    return false;
  }

  const today = new Date().toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei' });

  try {
    const [q56, q6208, tseQuote, tsmcQuote, honhaiQuote, news, soxQuote, tsmQuote, nqQuote] = await Promise.all([
      getQuote('0056'),
      getQuote('006208'),
      getQuote('IX0001'),
      getQuote('2330'),
      getQuote('2317'),
      fetchTopHeadlines(12),
      yahooFinance.quote('^SOX').catch(() => null),
      yahooFinance.quote('TSM').catch(() => null),
      yahooFinance.quote('NQ=F').catch(() => null)
    ]);

    const price56 = q56?.closePrice || q56?.lastPrice || 0;
    const change56 = parseFloat(q56?.changePercent || q56?.change || 0);
    const sign56 = change56 >= 0 ? '+' : '';

    const price6208 = q6208?.closePrice || q6208?.lastPrice || 0;
    const change6208 = parseFloat(q6208?.changePercent || q6208?.change || 0);
    const sign6208 = change6208 >= 0 ? '+' : '';

    const tseClose = tseQuote?.closePrice || tseQuote?.lastPrice || 0;
    const tsePointsChange = parseFloat(
      tseQuote?.change !== undefined && tseQuote?.change !== null
        ? tseQuote.change
        : (tseClose && tseQuote?.previousClose ? tseClose - tseQuote.previousClose : 0)
    );
    const tsePointsStr = `${tsePointsChange >= 0 ? '+' : ''}${Number.isInteger(tsePointsChange) ? tsePointsChange : tsePointsChange.toFixed(2)}`;
    const tseChange = parseFloat(tseQuote?.changePercent || 0);
    const tseSign = tseChange >= 0 ? '+' : '';
    const rawVal = tseQuote?.total?.tradeValue || 0;
    const tseValBillion = Math.round(rawVal / 100000000);

    const tsmcPrice = tsmcQuote?.lastPrice || tsmcQuote?.closePrice || 0;
    const tsmcChange = parseFloat(tsmcQuote?.changePercent || tsmcQuote?.change || 0);
    const tsmcSign = tsmcChange >= 0 ? '+' : '';

    const honhaiPrice = honhaiQuote?.lastPrice || honhaiQuote?.closePrice || 0;
    const honhaiChange = parseFloat(honhaiQuote?.changePercent || honhaiQuote?.change || 0);
    const honhaiSign = honhaiChange >= 0 ? '+' : '';

    const soxChangeNum = usChangePct(soxQuote);
    const tsmChangeNum = usChangePct(tsmQuote);
    const nqChangeNum = usChangePct(nqQuote);
    const soxChange = soxChangeNum.toFixed(2);
    const tsmChange = tsmChangeNum.toFixed(2);
    const nqChange = nqChangeNum.toFixed(2);
    const soxSign = soxChangeNum >= 0 ? '+' : '';
    const tsmSign = tsmChangeNum >= 0 ? '+' : '';
    const nqSign = nqChangeNum >= 0 ? '+' : '';

    const newsText = (news || []).map((n, i) => `${i + 1}. ${n.title}`).join('\n');

    // 休市提醒改由前一天 23:00 專推，不再塞進 14:05
    const ruleCtx = {
      tseClose, tseChange, tsePointsStr, price56, change56, price6208, change6208,
      tsmcChange, soxChange, tsmChange, nqChange, topNewsTitle: news?.[0]?.title
    };
    const { bias, score, note } = buildPostBias(ruleCtx, session);
    logger.info('PostMarket', `14:05 風向 bias=${bias} score=${score} skipTomorrow=${session.skipTomorrow} note=${note || '-'} TW=${tseChange}% SOX=${soxChange}%`);

    let aiVerdict = generatePostMarketRuleBased(ruleCtx, session);

    const biasDirective = bias === 'bull'
      ? `【綜合判定＝偏多 score ${score}】「能不能追」必須給偏多答案：強勢寫【可以追】，普通偏多寫【可以逢回接】。禁止再寫「不能追／不建議追」。${note || ''}`
      : bias === 'bear'
        ? `【綜合判定＝偏空 score ${score}】「能不能追」才寫【不能追】或【先別追】。${note || ''}`
        : `【綜合判定＝中性 score ${score}】「能不能追」寫【先看半小時再決定】，不要預設不能追。${note || ''}`;

    const nextDayBan = session.skipTomorrow
      ? `\n【休市口徑最高禁令】${session.banReason}！全文禁止出現「明天」「明日」；一律改用「${session.horizonWord}／${session.nextOpen}」。標題與條目用「${session.observeLabel}」「${session.actionLabel}」。\n`
      : '';

    if (process.env.GEMINI_API_KEY) {
      try {
        const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
        const prompt = `${buildPushSystemPreamble('14:05 盤後整理推播')}

今日台股已收盤。這則要和 08:40 盤前風向同一個人、同一套溫和語氣。
重點是「今日結構＋${session.observeLabel}」，不是算命保證漲跌。
台股今日收盤權重最高；美股／期貨只是參考，歷史上常有台股與美股不同步，遇到背離要明說。
${nextDayBan}
${biasDirective}

【今日台股收盤（主軸）】：
- 加權指數：${tseClose} 點 (${tsePointsStr} 點 / ${tseSign}${tseChange}%)，成交約 ${tseValBillion} 億
- 0056：NT$ ${price56} (${sign56}${change56}%)
- 006208：NT$ ${price6208} (${sign6208}${change6208}%)
- 台積電 2330：NT$ ${tsmcPrice} (${tsmcSign}${tsmcChange}%)
- 鴻海 2317：NT$ ${honhaiPrice} (${honhaiSign}${honhaiChange}%)

【外盤參考（可與台股背離；勿說太滿）】：
- 費半 ^SOX：${soxSign}${soxChange}%
- 台積電 ADR TSM：${tsmSign}${tsmChange}%
- 小那期 NQ=F：${nqSign}${nqChange}%

【新聞僅供補充】：
${newsText || '暫無重大新聞'}

【輸出格式｜只准五行】：
• 今日結構／${session.observeLabel}：【震盪偏多】或【震盪偏空】或【高檔震盪】
• 今天漲跌核心原因：用真實數據＋要聞；有台／美背離要點出
• 0056 / 006208 現況：一句話
• 能不能追：必須選邊——【可以追】／【可以逢回接】／【先看半小時再決定】／【先別追】／【不能追】；禁止每次都寫不能追
• ${session.actionLabel}：跟「能不能追」一致給動作；語氣正常，不要嗆；時間點用「${session.nextOpen}」

【禁止】：保證漲跌；偏多還說不能追；只會跟美股喊；投資盈虧自負${session.skipTomorrow ? '；禁止「明天／明日」' : ''}。`;

        const candidateModels = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite'];
        for (const modelName of candidateModels) {
          try {
            const model = genAI.getGenerativeModel({
              model: modelName,
              generationConfig: { temperature: 0.2 }
            });
            const res = await model.generateContent(prompt);
            const text = sanitizePostVerdict(res.response.text().trim(), bias, session);
            if (text) {
              aiVerdict = text;
              break;
            }
          } catch (modelErr) {
            logger.warn('PostMarket', `模型 ${modelName} 失敗: ${modelErr.message}`);
          }
        }
      } catch (geminiError) {
        logger.warn('PostMarket', 'Gemini 無法連線，改用規則引擎: ' + geminiError.message);
      }
    }

    const dataLine = `加權 ${tseClose} (${tsePointsStr}/${tseSign}${tseChange}%)｜0056 ${sign56}${change56}%｜006208 ${sign6208}${change6208}%｜2330 ${tsmcSign}${tsmcChange}%｜外盤 SOX ${soxSign}${soxChange}% TSM ${tsmSign}${tsmChange}%`;
    const html = `🎯 <b>財神熊｜14:05 ${session.titleSuffix} — ${today}</b>

<b>📌 今日收盤概況：</b>
• <b>加權指數：</b><code>${tseClose} 點 (${tsePointsStr} 點 / ${tseSign}${tseChange}%) | 成交約 ${tseValBillion} 億</code>
• <b>0056 元大高股息：</b><code>NT$ ${price56} (${sign56}${change56}%)</code>
• <b>006208 富邦台50：</b><code>NT$ ${price6208} (${sign6208}${change6208}%)</code>
• <b>台積電：</b><code>NT$ ${tsmcPrice} (${tsmcSign}${tsmcChange}%)</code>
• <b>外盤參考：</b><code>費半 ${soxSign}${soxChange}%｜TSM ${tsmSign}${tsmChange}%｜NQ ${nqSign}${nqChange}%</code>

${aiVerdict}`;

    const ok = await sendHTML(html);
    if (ok) {
      const horizon = session.horizonWord;
      await savePushContext({
        type: 'postmarket',
        bias,
        summary: bias === 'bull' ? `今日台股結構偏多，${horizon}觀察續抱／逢回` : bias === 'bear' ? `今日台股結構偏弱，${horizon}先防禦` : `今日震盪拉鋸，${horizon}先觀察`,
        dataLine,
        verdict: aiVerdict
      });
    }
    logger.info('PostMarket', `✅ 14:05 盤後推播發送${ok ? '完成' : '失敗'}`);
    return ok;
  } catch (e) {
    logger.error('PostMarket', '14:05 推播失敗: ' + e.message, e);
    return false;
  }
};
