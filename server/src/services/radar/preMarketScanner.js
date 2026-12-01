import { logger } from '../../utils/logger.js';
import { getQuote } from '../fugle/marketData.js';
import { fetchTopHeadlines } from '../news/cnyesNews.js';
import { sendHTML } from '../notify/telegram.js';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { isTradingDay } from '../../utils/helpers.js';
import { LINE_CHANNEL_ID } from '../../config/index.js';
import YahooFinance from 'yahoo-finance2';
import { buildPushSystemPreamble, savePushContext } from '../ai/caishenBear.js';

const yahooFinance = new YahooFinance({ suppressNotices: ['yahooSurvey'] });

/** Yahoo 在台股盤前常只剩昨收；優先取盤後／盤前變動，才不會跟「美股明明漲了」脫節 */
function usChangePct(quote) {
  if (!quote) return 0;
  const candidates = [
    quote.postMarketChangePercent,
    quote.preMarketChangePercent,
    quote.regularMarketChangePercent
  ];
  for (const raw of candidates) {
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
 * 綜合「昨夜美股 + 今晨期貨／台積電試撮」
 * - 美股是參考，不是唯一
 * - 允許背離：美跌台強、美漲台弱都要能判出來
 */
function buildExternalBias({ soxChange, tsmChange, nvdaChange, nqChange, esChange, tsmcTrialPct }) {
  const sox = parseFloat(soxChange) || 0;
  const tsm = parseFloat(tsmChange) || 0;
  const nvda = parseFloat(nvdaChange) || 0;
  const nq = parseFloat(nqChange) || 0;
  const es = parseFloat(esChange) || 0;
  const trial = tsmcTrialPct !== null && tsmcTrialPct !== undefined ? parseFloat(tsmcTrialPct) : null;

  // 昨夜美股：參考權重（不要壓過台股本土訊號）
  const overnightScore =
    (sox >= 0.3 ? 1 : sox <= -0.3 ? -1 : 0) +
    (tsm >= 0.3 ? 1 : tsm <= -0.3 ? -1 : 0) +
    (nvda >= 0.5 ? 1 : nvda <= -0.5 ? -1 : 0);

  // 今晨更贴近台股开盘：期貨 + 台積電試撮（權重更高）
  const morningScore =
    (nq >= 0.25 ? 2 : nq <= -0.25 ? -2 : 0) +
    (es >= 0.2 ? 1 : es <= -0.2 ? -1 : 0) +
    (trial !== null ? (trial >= 0.3 ? 3 : trial <= -0.3 ? -3 : 0) : 0);

  const score = overnightScore + morningScore;
  const overnightGreen = sox > 0 && tsm > 0;
  const overnightRed = sox < 0 && tsm < 0;
  const trialGreen = trial !== null && trial >= 0.3;
  const trialRed = trial !== null && trial <= -0.3;
  const morningGreen = nq >= 0.2 || trialGreen;
  const morningRed = nq <= -0.2 || trialRed;

  // 背離：美股與台股開盤訊號不同向
  const divergeUsDownTwUp = overnightRed && (trialGreen || nq >= 0.25);
  const divergeUsUpTwDown = overnightGreen && (trialRed || nq <= -0.25);

  let bias = 'neutral';
  let note = '';

  if (divergeUsDownTwUp) {
    // 經典：美股跌、台股試撮／亞盤期貨卻轉強 → 可偏多或中性偏多，不要死跟美股喊空
    bias = trialGreen || nq >= 0.4 ? 'bull' : 'neutral';
    note = '背離：昨夜美股偏弱，但今晨台積電試撮／亞盤期貨轉強，台股未必跟跌。';
  } else if (divergeUsUpTwDown) {
    // 美股漲、台股試撮卻弱 → 不可無腦跟多
    bias = trialRed || nq <= -0.4 ? 'bear' : 'neutral';
    note = '背離：昨夜美股偏強，但今晨台積電試撮／亞盤期貨偏弱，台股未必開高。';
  } else if (score >= 3) {
    bias = 'bull';
  } else if (score <= -3) {
    bias = 'bear';
  } else if (overnightGreen && morningGreen) {
    bias = 'bull';
  } else if (overnightRed && morningRed) {
    bias = 'bear';
  }

  // 軟約束：兩邊同向時，不要被新聞標題帶去唱反調；有背離則尊重本土訊號
  return {
    bias,
    score,
    overnightGreen,
    overnightRed,
    morningGreen,
    morningRed,
    divergeUsDownTwUp,
    divergeUsUpTwDown,
    note
  };
}

function generatePreMarketRuleBased(ctx) {
  const {
    soxChange, tsmChange, nvdaChange, nqChange, esChange,
    tsmcTrialPct, tsePrevClose, topNewsTitle
  } = ctx;
  const { bias, note, divergeUsDownTwUp, divergeUsUpTwDown } = buildExternalBias(ctx);
  const newsBit = topNewsTitle ? `市場也在看「${topNewsTitle}」。` : '';
  const dataBit = `昨夜費半 ${fmtPct(soxChange)}%、台積電 ADR ${fmtPct(tsmChange)}%、輝達 ${fmtPct(nvdaChange)}%；今晨小那期 ${fmtPct(nqChange)}%、標普期 ${fmtPct(esChange)}%${tsmcTrialPct !== null ? `，台積電試撮 ${fmtPct(tsmcTrialPct)}%` : ''}`;

  if (bias === 'bull') {
    const why = divergeUsDownTwUp
      ? '美股雖弱，但今晨本土試撮／期貨較強，先偏多看待台股開盤。'
      : '美股與今晨本土訊號大致同向偏多。';
    const strong = (parseFloat(nqChange) || 0) >= 0.4 || (tsmcTrialPct !== null && parseFloat(tsmcTrialPct) >= 0.6);
    return [
      '• 開盤風向：【偏多／預估開高或偏強】',
      `• 今天怎麼跟：${strong ? '【可以追／偏多接】' : '【可以逢回接】'}`,
      `• 依據：${dataBit}。${why}${note ? note : ''}${newsBit}`,
      `• 今日應對：${strong ? '【偏多可接】' : '【偏多，逢回可接】'}— 開盤站穩昨收 ${tsePrevClose} 點附近就能做，不必只會說不能追。`
    ].join('\n');
  }

  if (bias === 'bear') {
    const why = divergeUsUpTwDown
      ? '美股雖強，但今晨本土試撮／期貨偏弱，先保守看待台股開盤。'
      : '美股與今晨本土訊號大致同向偏弱。';
    return [
      '• 開盤風向：【偏空／預估開低或偏弱】',
      '• 今天怎麼跟：【先別追】',
      `• 依據：${dataBit}。${why}${note ? note : ''}${newsBit}`,
      `• 今日應對：【先別追／防守】— 盯 ${tsePrevClose} 點有沒有守住。`
    ].join('\n');
  }

  const midWhy = note || '美股與台股開盤訊號還沒一邊倒，先看半小時。';
  return [
    '• 開盤風向：【平盤附近／多空拉鋸】',
    '• 今天怎麼跟：【先看半小時再決定】',
    `• 依據：${dataBit}。${midWhy}${newsBit}`,
    `• 今日應對：【先看半小時再選邊】— 不是預設不能追；看 ${tsePrevClose} 點附近誰先出手。`
  ].join('\n');
}

function sanitizeAiVerdict(text, bias, meta = {}) {
  if (!text) return text;
  const out = text;

  // 偏多時若還寫不能追／先別追，視為沒判斷
  if (bias === 'bull' && /(不能追|先別追|不建議追|不可追)/.test(out) && !/(可以追|可以逢回|偏多可接|逢回可接)/.test(out)) {
    logger.warn('PreMarket', 'AI 偏多卻仍寫不能追，改採規則引擎結果');
    return null;
  }
  // 只在「沒有背離、訊號同向」時，才擋明顯唱反調；有背離就允許 AI 講台股跟美股不同步
  if (bias === 'bull' && !meta.divergeUsUpTwDown) {
    const bearish = /(全面看跌|開低殺盤|空方全面|趕快減碼賣光)/;
    if (bearish.test(out)) {
      logger.warn('PreMarket', 'AI 在綜合偏多時過度唱空，改採規則引擎結果');
      return null;
    }
  }
  if (bias === 'bear' && !meta.divergeUsDownTwUp) {
    const bullish = /(開高衝鋒|全力做多|今天直接買進|空頭回補猛攻)/;
    if (bullish.test(out)) {
      logger.warn('PreMarket', 'AI 在綜合偏空時過度唱多，改採規則引擎結果');
      return null;
    }
  }
  return out;
}

export const runPreMarketScan = async (force = false) => {
  if (!force && !isTradingDay()) {
    logger.info('PreMarket', '🛑 今日為台股休市日／連假，不執行 08:40 盤前快報');
    return false;
  }

  logger.info('PreMarket', '🌅 執行 08:40 盤前試撮與開盤風向快報...');

  const hasTarget = LINE_CHANNEL_ID || process.env.LINE_CHANNEL_ID || process.env.LINE_CHANNEL_ACCESS_TOKEN || (process.env.ENABLE_TELEGRAM === 'true' && process.env.TELEGRAM_CHAT_ID);
  if (!hasTarget) {
    logger.warn('PreMarket', '未設定推播目標 (LINE 或 TG)，跳過 08:40 推播');
    return false;
  }

  const today = new Date().toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei' });

  try {
    const [tsmQuote, nvdaQuote, soxQuote, nqQuote, esQuote, news, tseQuote, tsmcQuote] = await Promise.all([
      yahooFinance.quote('TSM').catch(() => null),
      yahooFinance.quote('NVDA').catch(() => null),
      yahooFinance.quote('^SOX').catch(() => null),
      yahooFinance.quote('NQ=F').catch(() => null),
      yahooFinance.quote('ES=F').catch(() => null),
      fetchTopHeadlines(10),
      getQuote('IX0001'),
      getQuote('2330')
    ]);

    const tsmChangeNum = usChangePct(tsmQuote);
    const nvdaChangeNum = usChangePct(nvdaQuote);
    const soxChangeNum = usChangePct(soxQuote);
    const nqChangeNum = usChangePct(nqQuote);
    const esChangeNum = usChangePct(esQuote);

    const tsmPrice = tsmQuote?.regularMarketPrice || 0;
    const nvdaPrice = nvdaQuote?.regularMarketPrice || 0;
    const soxPrice = soxQuote?.regularMarketPrice || 0;
    const nqPrice = nqQuote?.regularMarketPrice || 0;
    const esPrice = esQuote?.regularMarketPrice || 0;

    const tsmChange = tsmChangeNum.toFixed(2);
    const nvdaChange = nvdaChangeNum.toFixed(2);
    const soxChange = soxChangeNum.toFixed(2);
    const nqChange = nqChangeNum.toFixed(2);
    const esChange = esChangeNum.toFixed(2);

    const tsmSign = tsmChangeNum >= 0 ? '+' : '';
    const nvdaSign = nvdaChangeNum >= 0 ? '+' : '';
    const soxSign = soxChangeNum >= 0 ? '+' : '';
    const nqSign = nqChangeNum >= 0 ? '+' : '';
    const esSign = esChangeNum >= 0 ? '+' : '';

    const tsePrevClose = tseQuote?.previousClose || tseQuote?.closePrice || tseQuote?.lastPrice || 0;
    const tsmcPrevClose = tsmcQuote?.previousClose || tsmcQuote?.closePrice || tsmcQuote?.lastPrice || 0;

    const tsmcTrialPrice = tsmcQuote?.lastTrial?.price || 0;
    let tsmcTrialPct = null;
    let tsmcTrialText = '尚未撮合出參考價';
    if (tsmcTrialPrice > 0 && tsmcPrevClose > 0) {
      tsmcTrialPct = (((tsmcTrialPrice - tsmcPrevClose) / tsmcPrevClose) * 100).toFixed(2);
      const tSign = parseFloat(tsmcTrialPct) >= 0 ? '+' : '';
      tsmcTrialText = `試撮 ${tsmcTrialPrice} 元 (${tSign}${tsmcTrialPct}%，昨收 ${tsmcPrevClose} 元)`;
    }

    const ruleCtx = {
      soxChange, tsmChange, nvdaChange, nqChange, esChange,
      tsmcTrialPct, tsePrevClose, topNewsTitle: news?.[0]?.title
    };
    const biasMeta = buildExternalBias(ruleCtx);
    const { bias, score, note, divergeUsDownTwUp, divergeUsUpTwDown } = biasMeta;
    logger.info('PreMarket', `風向判定 bias=${bias} score=${score} note=${note || '-'} SOX=${soxChange}% TSM=${tsmChange}% NQ=${nqChange}% trial=${tsmcTrialPct}`);

    let aiVerdict = generatePreMarketRuleBased(ruleCtx);
    const newsText = (news || []).map((n, i) => `${i + 1}. ${n.title}`).join('\n');

    const biasDirective = bias === 'bull'
      ? `【綜合判定＝偏多 score ${score}】今天怎麼跟／今日應對必須給【可以追】或【可以逢回接】，禁止寫「不能追／先別追」。${note || ''}`
      : bias === 'bear'
        ? `【綜合判定＝偏空 score ${score}】今天才寫【先別追】。${note || ''}`
        : `【綜合判定＝中性 score ${score}】寫【先看半小時再決定】，不要預設不能追。${note || ''}`;

    if (process.env.GEMINI_API_KEY) {
      try {
        const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
        const prompt = `${buildPushSystemPreamble('08:40 盤前風向推播')}

現在是台灣時間早上 08:40，台股委託試撮階段。
美股是重要參考，但不是唯一；台積電試撮與今晨期貨權重更高。歷史上常有「美股跌、台股漲」或相反，遇到背離要明說。

${biasDirective}

【今晨 08:40 本土／亞盤（對台股開盤權重更高）】：
- 台積電 (2330) 試撮：${tsmcTrialText}
- 小那斯達克期貨 NQ=F：${nqPrice} (${nqSign}${nqChange}%)
- 標普期貨 ES=F：${esPrice} (${esSign}${esChange}%)

【昨夜美股（參考，可與台股背離）】：
- 台積電 ADR TSM：${tsmPrice} 美元 (${tsmSign}${tsmChange}%)
- 輝達 NVDA：${nvdaPrice} 美元 (${nvdaSign}${nvdaChange}%)
- 費半 ^SOX：${soxPrice} (${soxSign}${soxChange}%)
- 台股昨收：${tsePrevClose} 點；台積電昨收 ${tsmcPrevClose} 元

【新聞僅供補充，不可單獨決定多空】：
${newsText || '暫無突發重大新聞'}

【輸出格式｜只准四行】：
• 開盤風向：【偏多／開高】或【偏空／開低】或【平盤附近】
• 今天怎麼跟：必須選邊——【可以追】／【可以逢回接】／【先看半小時再決定】／【先別追】；禁止每次都寫不能追
• 依據：用真實％數；美股與試撮／期貨不同向要點出背離
• 今日應對：跟上一行一致給動作。不要保證漲跌。

【禁止】：偏多還說不能追；只會跟美股喊；被新聞標題帶去唱反調；投資盈虧自負。`;

        const candidateModels = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite'];
        for (const modelName of candidateModels) {
          try {
            const model = genAI.getGenerativeModel({
              model: modelName,
              generationConfig: { temperature: 0.1 }
            });
            const res = await model.generateContent(prompt);
            const text = sanitizeAiVerdict(res.response.text().trim(), bias, { divergeUsDownTwUp, divergeUsUpTwDown });
            if (text) {
              aiVerdict = text;
              break;
            }
          } catch (modelErr) {
            logger.warn('PreMarket', `模型 ${modelName} 失敗: ${modelErr.message}`);
          }
        }
      } catch (geminiError) {
        logger.warn('PreMarket', 'Gemini 無法連線，改用規則引擎: ' + geminiError.message);
      }
    }

    const dataLine = `費半 ${soxSign}${soxChange}%｜TSM ${tsmSign}${tsmChange}%｜NVDA ${nvdaSign}${nvdaChange}%｜NQ ${nqSign}${nqChange}%`;
    const html = `☀️ <b>財神熊｜08:40 盤前風向 — ${today}</b>

<code>外盤：${dataLine}</code>

${aiVerdict}`;

    const ok = await sendHTML(html);
    if (ok) {
      await savePushContext({
        type: 'premarket',
        bias,
        summary: bias === 'bull' ? '外盤偏多，盤前跟多不喊空' : bias === 'bear' ? '外盤偏空，先防禦不追多' : '外盤拉鋸，先看開盤半小時',
        dataLine,
        verdict: aiVerdict
      });
    }
    logger.info('PreMarket', `08:40 盤前快報發送結果: ${ok ? '成功' : '失敗'}`);
    return ok;
  } catch (error) {
    logger.error('PreMarket', '執行 08:40 盤前快報失敗: ' + error.message, error);
    return false;
  }
};
