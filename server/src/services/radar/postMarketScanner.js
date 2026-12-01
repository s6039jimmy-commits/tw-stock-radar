import { logger } from '../../utils/logger.js';
import { getQuote } from '../fugle/marketData.js';
import { fetchTopHeadlines } from '../news/cnyesNews.js';
import { sendHTML } from '../notify/telegram.js';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { isTradingDay, getMarketHolidayAlerts } from '../../utils/helpers.js';
import { LINE_CHANNEL_ID } from '../../config/index.js';
import { buildPushSystemPreamble, savePushContext } from '../ai/caishenBear.js';

function generatePostMarketRuleBased({ tseClose, tseChange, tseChangePercent, price56, change56, price6208, change6208, topNewsTitle }) {
  const cPct = parseFloat(tseChangePercent) || 0;

  let trend = '【高檔震盪】';
  let reason = topNewsTitle ? `市場焦點在於「${topNewsTitle}」，今日多空呈現拉鋸消化。` : '盤面缺乏重大單一事件衝擊，整體處於區間消化整理。';
  let etfStatus = `0056 (${change56}%) 與 006208 (${change6208}%) 處於區間震盪整理。`;
  let canChase = '【續抱不動，空手不建議追高】';
  let action = '【建議持股續抱，暫不建議進場追買】— 原因：大盤量縮整理方向未明，手上有部位續抱防守即可，空手者切勿心急追高。';

  if (cPct <= -2.0) {
    trend = '【空方全面殺盤】';
    reason = topNewsTitle
      ? `受「${topNewsTitle}」等重大利空風暴席捲，引爆市場恐慌與外資主力集中倒貨！`
      : '外圍重大突發利空重擊市場信心，引發權值股與外資主力集體恐慌性倒貨！';
    etfStatus = `0056 抗跌 (${change56}%)，006208 隨權值重挫回檔 (${change6208}%)。`;
    canChase = '【明確不可追，建議減碼】';
    action = '【強烈不建議進場，建議逢反彈減碼出清】— 原因：市場受重大利空籠罩引發多殺多，持股若轉弱先減碼 1/3 收回現金避險！';
  } else if (cPct <= -1.0) {
    trend = '【空方壓制】';
    reason = topNewsTitle
      ? `受到「${topNewsTitle}」等負面消息壓制，多方買盤退縮，權值股承壓回檔。`
      : '市場觀望氣氛濃厚且外圍利空壓頂，多方買盤縮手引發回檔修正。';
    etfStatus = `0056 高股息相對抗跌 (${change56}%)，006208 市值型隨大盤回檔整理 (${change6208}%)。`;
    canChase = '【不建議進場接刀】';
    action = '【明確不建議進場，建議保留現金等待築底】— 原因：大盤利空賣壓尚未完全消化，空手者切勿盲目接刀。';
  } else if (cPct >= 1.0) {
    trend = '【多方攻擊】';
    reason = topNewsTitle
      ? `受「${topNewsTitle}」等重磅利多帶動，法人買盤大舉湧入權值股點火！`
      : '外圍利多激勵與國際熱錢回流，大型權值股同步發動攻勢帶領大盤衝高！';
    etfStatus = `006208 權值動能強勁 (${change6208}%)，0056 穩定向上 (${change56}%)，多頭架構完好。`;
    canChase = '【強烈建議逢低分批買進】';
    action = '【明確建議加碼買進】— 原因：多方攻擊動能強勁，若手中部位拉回有守，建議分批加碼核心持股！';
  } else if (cPct > 0) {
    trend = '【震盪偏多】';
    reason = topNewsTitle
      ? `受「${topNewsTitle}」消息支撐，買盤逐步回流，盤面維持偏多輪動。`
      : '多方買盤穩步護盤，類股維持良性輪動。';
    etfStatus = `0056 與 006208 表現穩健，盤面呈現良性輪動。`;
    canChase = '【建議逢低分批布局】';
    action = '【建議逢低分批加碼】— 原因：盤面結構穩健，建議趁盤中壓回時分批布局優質標的。';
  }

  return `• 今日結構／明日觀察：${trend}\n• 今天漲跌核心原因：${reason}\n• 0056 / 006208 現況：${etfStatus}\n• 能不能追：${canChase}\n• 明日應對：${action}`;
}

export const runPostMarketScan = async () => {
  if (!isTradingDay()) {
    logger.info('PostMarket', '🛑 今日為台股休市日／連假，不執行 14:05 推播');
    return false;
  }

  logger.info('PostMarket', '📊 執行 14:05 大盤明日漲跌預測推播...');

  const hasTarget = LINE_CHANNEL_ID || process.env.LINE_CHANNEL_ID || process.env.LINE_CHANNEL_ACCESS_TOKEN || (process.env.ENABLE_TELEGRAM === 'true' && process.env.TELEGRAM_CHAT_ID);
  if (!hasTarget) {
    logger.warn('PostMarket', '未設定推播目標 (LINE 或 TG)，跳過 14:05 推播');
    return false;
  }

  const today = new Date().toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei' });

  try {
    const [q56, q6208, tseQuote, tsmcQuote, honhaiQuote, news] = await Promise.all([
      getQuote('0056'),
      getQuote('006208'),
      getQuote('IX0001'),
      getQuote('2330'),
      getQuote('2317'),
      fetchTopHeadlines(12)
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

    const newsText = (news || []).map((n, i) => `${i + 1}. ${n.title}`).join('\n');

    // 檢查明日台股或美股是否有休市（提前在 14:05 預告）
    const holidayAlerts = getMarketHolidayAlerts();
    let holidaySection = '';
    if (holidayAlerts.length > 0) {
      holidaySection = '\n' + holidayAlerts.join('\n') + '\n';
    }

    let aiVerdict = generatePostMarketRuleBased({ tseClose, tseChange, tseChangePercent: tseChange, price56, change56, price6208, change6208, topNewsTitle: news?.[0]?.title });

    if (process.env.GEMINI_API_KEY) {
      try {
        const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
        const dayBias = tseChange >= 0.3 ? 'bull' : tseChange <= -0.3 ? 'bear' : 'neutral';
        const dayBiasRule = dayBias === 'bull'
          ? '今日大盤收紅：明日觀察可寫震盪偏多／續抱，禁止無故改口唱大崩盤。'
          : dayBias === 'bear'
            ? '今日大盤收黑：明日觀察可寫震盪偏空／先防禦，禁止硬拗明天必大漲。'
            : '今日大盤平盤附近：誠實寫震盪，不要神預測明天必漲必跌。';

        const prompt = `${buildPushSystemPreamble('14:05 盤後整理推播')}

今日台股盤後數據已正式結算。
禁止亂猜「明天一定漲／跌」；只能依今天真實收盤給「明日觀察重點」。口吻要像群組財神熊本人。

${dayBiasRule}

【今日收盤真實數據】：
- 加權指數大盤：收盤 ${tseClose} 點 (${tsePointsStr} 點 / ${tseSign}${tseChange}%)，成交量約 ${tseValBillion} 億元
- 0056 (元大高股息)：收盤價 NT$ ${price56} (${sign56}${change56}%)
- 006208 (富邦台50)：收盤價 NT$ ${price6208} (${sign6208}${change6208}%)
- 台積電 (2330)：收盤價 NT$ ${tsmcPrice} (${tsmcSign}${tsmcChange}%)
- 鴻海 (2317)：收盤價 NT$ ${honhaiPrice} (${honhaiSign}${honhaiChange}%)

【今日重大財經要聞與焦點事件】：
${newsText || '暫無重大新聞'}

【必須嚴格遵守的輸出格式】（直接輸出以下五行）：
• 今日結構／明日觀察：【震盪偏多】或【震盪偏空】或【高檔震盪】（不要寫「明天一定漲／一定跌」這種神預測）
• 今天漲跌核心原因：必須結合要聞用大白話講真因，禁止只講均線／回測／獲利回吐空話
• 0056 / 006208 現況：一句話總結強弱
• 能不能追：【可以逢低分批買】或【續抱不動，切勿追高】或【反彈減碼】或【不可追，等拉回】
• 明日應對：依今天收盤方向給具體動作（偏紅→續抱／逢回接；偏黑→先別追／減一點；平盤→續抱觀察），並給一個關鍵觀察點位。

【禁止】：裝神棍保證漲跌；技術面空話；投資盈虧自負／老手／勝率。`;

        const candidateModels = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite'];
        let text = null;
        for (const modelName of candidateModels) {
          try {
            const model = genAI.getGenerativeModel({
              model: modelName,
              generationConfig: { temperature: 0.1 }
            });
            const res = await model.generateContent(prompt);
            text = res.response.text().trim();
            if (text) {
              aiVerdict = text;
              break;
            }
          } catch (modelErr) {
            logger.warn('PostMarket', `模型 ${modelName} 失敗: ${modelErr.message}`);
          }
        }
      } catch (geminiError) {
        logger.warn('PostMarket', 'Gemini API 額度不足或暫時無法連線，啟用智慧型規則引擎產出分析: ' + geminiError.message);
      }
    }

    const dataLine = `加權 ${tseClose} (${tsePointsStr}/${tseSign}${tseChange}%)｜0056 ${sign56}${change56}%｜006208 ${sign6208}${change6208}%｜2330 ${tsmcSign}${tsmcChange}%`;
    const pushBias = tseChange >= 0.3 ? 'bull' : tseChange <= -0.3 ? 'bear' : 'neutral';
    const html = `🎯 <b>財神熊｜14:05 盤後整理／明日觀察 — ${today}</b>

<b>📌 今日收盤概況：</b>
• <b>加權指數：</b><code>${tseClose} 點 (${tsePointsStr} 點 / ${tseSign}${tseChange}%) | 成交約 ${tseValBillion} 億</code>
• <b>0056 元大高股息：</b><code>NT$ ${price56} (${sign56}${change56}%)</code>
• <b>006208 富邦台50：</b><code>NT$ ${price6208} (${sign6208}${change6208}%)</code>
• <b>台積電：</b><code>NT$ ${tsmcPrice} (${tsmcSign}${tsmcChange}%)</code>
${holidaySection}
${aiVerdict}`;

    const ok = await sendHTML(html);
    if (ok) {
      await savePushContext({
        type: 'postmarket',
        bias: pushBias,
        summary: pushBias === 'bull' ? '今日收紅，明日觀察偏多／續抱' : pushBias === 'bear' ? '今日收黑，明日先防禦不追' : '今日平盤附近，明日觀察震盪',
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