import axios from 'axios';
import YahooFinance from 'yahoo-finance2';
import { logger } from '../../utils/logger.js';
import { getQuote } from '../fugle/marketData.js';
import { fetchTopHeadlines, fetchNewsByTicker } from '../news/cnyesNews.js';
import { fetchNewsForStock } from '../news/googleNews.js';
import { GoogleGenerativeAI, HarmCategory, HarmBlockThreshold } from '@google/generative-ai';

const yahooFinance = new YahooFinance({ suppressNotices: ['yahooSurvey'] });

// 常用熱門美股代碼與名稱對照表
const US_STOCK_MAP = {
  // 科技巨頭與熱門標的
  '輝達': { symbol: 'NVDA', name: '輝達 (NVIDIA)' },
  'nvda': { symbol: 'NVDA', name: '輝達 (NVIDIA)' },
  'nvidia': { symbol: 'NVDA', name: '輝達 (NVIDIA)' },
  '特斯拉': { symbol: 'TSLA', name: '特斯拉 (Tesla)' },
  'tsla': { symbol: 'TSLA', name: '特斯拉 (Tesla)' },
  'tesla': { symbol: 'TSLA', name: '特斯拉 (Tesla)' },
  '蘋果': { symbol: 'AAPL', name: '蘋果 (Apple)' },
  'aapl': { symbol: 'AAPL', name: '蘋果 (Apple)' },
  'apple': { symbol: 'AAPL', name: '蘋果 (Apple)' },
  '微軟': { symbol: 'MSFT', name: '微軟 (Microsoft)' },
  'msft': { symbol: 'MSFT', name: '微軟 (Microsoft)' },
  '超微': { symbol: 'AMD', name: '超微 (AMD)' },
  'amd': { symbol: 'AMD', name: '超微 (AMD)' },
  '台積電adr': { symbol: 'TSM', name: '台積電 ADR' },
  'tsm': { symbol: 'TSM', name: '台積電 ADR' },
  'tsmc adr': { symbol: 'TSM', name: '台積電 ADR' },
  '聯電adr': { symbol: 'UMC', name: '聯電 ADR' },
  'umc': { symbol: 'UMC', name: '聯電 ADR' },
  '鴻海adr': { symbol: 'HNHPF', name: '鴻海 ADR' },
  '谷歌': { symbol: 'GOOGL', name: 'Alphabet / Google' },
  'google': { symbol: 'GOOGL', name: 'Alphabet / Google' },
  'googl': { symbol: 'GOOGL', name: 'Alphabet / Google' },
  '亞馬遜': { symbol: 'AMZN', name: '亞馬遜 (Amazon)' },
  'amzn': { symbol: 'AMZN', name: '亞馬遜 (Amazon)' },
  'amazon': { symbol: 'AMZN', name: '亞馬遜 (Amazon)' },
  'meta': { symbol: 'META', name: 'Meta' },
  '臉書': { symbol: 'META', name: 'Meta' },
  '博通': { symbol: 'AVGO', name: '博通 (Broadcom)' },
  'avgo': { symbol: 'AVGO', name: '博通 (Broadcom)' },
  '美光': { symbol: 'MU', name: '美光 (Micron)' },
  'mu': { symbol: 'MU', name: '美光 (Micron)' },
  '高通': { symbol: 'QCOM', name: '高通 (Qualcomm)' },
  'qcom': { symbol: 'QCOM', name: '高通 (Qualcomm)' },
  '英特爾': { symbol: 'INTC', name: '英特爾 (Intel)' },
  'intel': { symbol: 'INTC', name: '英特爾 (Intel)' },
  'smci': { symbol: 'SMCI', name: '美超微 (Supermicro)' },
  '美超微': { symbol: 'SMCI', name: '美超微 (Supermicro)' },
  'pltr': { symbol: 'PLTR', name: 'Palantir' },
  'palantir': { symbol: 'PLTR', name: 'Palantir' },

  // 指數與主要 ETF（較長代號必須排在短代號前匹配，避免 qqqm 被 qqq 吃掉）
  '納斯達克': { symbol: '^IXIC', name: '納斯達克綜合指數' },
  '那斯達克': { symbol: '^IXIC', name: '那斯達克綜合指數' },
  '納指': { symbol: '^IXIC', name: '納斯達克綜合指數' },
  '那指': { symbol: '^IXIC', name: '納斯達克綜合指數' },
  'qqqm': { symbol: 'QQQM', name: 'Invesco QQQM 納指 ETF' },
  'qqq': { symbol: 'QQQ', name: 'Invesco QQQ 納指 ETF' },
  'ewt': { symbol: 'EWT', name: 'iShares 台股 ETF (EWT)' },
  'iwm': { symbol: 'IWM', name: 'iShares 羅素 2000 ETF' },
  'dia': { symbol: 'DIA', name: 'SPDR 道瓊 ETF' },
  'tqqq': { symbol: 'TQQQ', name: 'ProShares 3x 納指 ETF' },
  'sqqq': { symbol: 'SQQQ', name: 'ProShares -3x 納指 ETF' },
  '費城半導體': { symbol: '^SOX', name: '費城半導體指數' },
  '費半': { symbol: '^SOX', name: '費城半導體指數' },
  'sox': { symbol: '^SOX', name: '費城半導體指數' },
  'soxx': { symbol: 'SOXX', name: 'iShares 半導體 ETF' },
  '標普500': { symbol: '^GSPC', name: '標普 500 指數' },
  '標普': { symbol: '^GSPC', name: '標普 500 指數' },
  's&p500': { symbol: '^GSPC', name: '標普 500 指數' },
  's&p': { symbol: '^GSPC', name: '標普 500 指數' },
  'spy': { symbol: 'SPY', name: 'SPDR 標普 500 ETF' },
  'voo': { symbol: 'VOO', name: 'Vanguard 標普 500 ETF' },
  '道瓊': { symbol: '^DJI', name: '道瓊工業指數' },
  '道瓊指數': { symbol: '^DJI', name: '道瓊工業指數' },
  'hood': { symbol: 'HOOD', name: 'Robinhood' },
  'coin': { symbol: 'COIN', name: 'Coinbase' },
  'arm': { symbol: 'ARM', name: 'Arm Holdings' },
  'orcl': { symbol: 'ORCL', name: 'Oracle' },
  'crm': { symbol: 'CRM', name: 'Salesforce' },
  'nflx': { symbol: 'NFLX', name: 'Netflix' },
  'baba': { symbol: 'BABA', name: '阿里巴巴 ADR' },
  'jd': { symbol: 'JD', name: '京東 ADR' },
  'pdd': { symbol: 'PDD', name: '拼多多 ADR' },
  'nvo': { symbol: 'NVO', name: 'Novo Nordisk' },
  'lly': { symbol: 'LLY', name: 'Eli Lilly' }
};

// 常見英文口語字，禁止當成美股代號亂查
const US_TICKER_STOPWORDS = new Set([
  'a', 'i', 'am', 'an', 'as', 'at', 'be', 'by', 'do', 'go', 'if', 'in', 'is', 'it', 'me', 'my', 'no', 'of', 'ok', 'on', 'or', 'so', 'to', 'up', 'us', 'we',
  'ai', 'all', 'and', 'are', 'buy', 'can', 'ceo', 'cfo', 'cto', 'day', 'etf', 'fed', 'for', 'get', 'has', 'how', 'ipo', 'its', 'let', 'low', 'new', 'not', 'now', 'out', 'own', 'put', 'run', 'see', 'set', 'the', 'top', 'try', 'two', 'use', 'via', 'vs', 'who', 'why', 'yes', 'you',
  'call', 'come', 'from', 'have', 'high', 'into', 'just', 'like', 'long', 'look', 'make', 'more', 'next', 'only', 'over', 'peer', 'real', 'sell', 'short', 'that', 'this', 'what', 'when', 'with', 'your',
  'about', 'after', 'again', 'being', 'break', 'close', 'could', 'daily', 'doing', 'entry', 'first', 'great', 'index', 'money', 'month', 'night', 'other', 'price', 'right', 'share', 'should', 'still', 'stock', 'there', 'these', 'think', 'today', 'trade', 'under', 'watch', 'which', 'would', 'year'
]);

const yahooQuoteCache = new Map();

const fetchYahooQuoteCached = async (symbol) => {
  const key = String(symbol || '').toUpperCase();
  if (!key) return null;
  if (yahooQuoteCache.has(key)) return yahooQuoteCache.get(key);
  try {
    const quote = await yahooFinance.quote(key);
    yahooQuoteCache.set(key, quote || null);
    return quote || null;
  } catch (e) {
    yahooQuoteCache.set(key, null);
    return null;
  }
};

export const resolveUSStockFromMap = (query) => {
  if (!query) return null;
  const q = query.toLowerCase();
  // 長 key 優先：qqqm > qqq、soxx > sox，避免短代號誤吃長代號
  const entries = Object.entries(US_STOCK_MAP).sort((a, b) => b[0].length - a[0].length);

  for (const [key, val] of entries) {
    if (/^[a-z0-9.^&]+$/i.test(key)) {
      // 英文代號用邊界匹配，禁止 qqq 命中 qqqm 裡的 qqq
      const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(^|[^a-z0-9])${escaped}(?![a-z0-9])`, 'i');
      if (re.test(q)) return val;
    } else if (q.includes(key)) {
      return val;
    }
  }
  return null;
};

/**
 * 從句子抽出可能的美股代號（英文 1~5 碼 / 含點的指數）
 */
export const extractUSTickerCandidates = (query) => {
  if (!query) return [];
  const found = [];
  const re = /(?<![A-Za-z0-9])(\^?[A-Za-z]{1,5}(?:-[A-Za-z])?|\^[A-Za-z]{2,5}|[A-Za-z]{1,5}=F)(?![A-Za-z0-9])/g;
  let m;
  while ((m = re.exec(query)) !== null) {
    const raw = m[1];
    const upper = raw.toUpperCase();
    const base = upper.replace(/^\^/, '').replace(/=F$/, '').replace(/-/g, '');
    if (US_TICKER_STOPWORDS.has(base.toLowerCase())) continue;
    if (!found.includes(upper)) found.push(upper);
  }
  // 長代號優先，避免先吃到短字
  return found.sort((a, b) => b.length - a.length);
};

/**
 * 同步：只查內建對照表
 * 非同步：對照表沒中時，用 Yahoo 動態確認英文代號（解決「問美股都不知道」）
 */
export const resolveUSStock = (query) => resolveUSStockFromMap(query);

export const resolveUSStockAsync = async (query) => {
  const mapped = resolveUSStockFromMap(query);
  if (mapped) {
    const quote = await fetchYahooQuoteCached(mapped.symbol);
    return { ...mapped, quote: quote || null };
  }

  const candidates = extractUSTickerCandidates(query);
  for (const symbol of candidates) {
    const quote = await fetchYahooQuoteCached(symbol);
    if (!quote) continue;
    const type = String(quote.quoteType || '').toUpperCase();
    const price = quote.regularMarketPrice ?? quote.postMarketPrice ?? quote.preMarketPrice;
    if (price == null) continue;
    if (type && !/(EQUITY|ETF|INDEX|MUTUALFUND|CRYPTOCURRENCY)/.test(type)) continue;
    const name = quote.shortName || quote.longName || symbol;
    logger.info('LINEReply', `Yahoo 動態辨識美股代號 ${symbol} (${name})`);
    return { symbol, name, quote };
  }
  return null;
};

export const isUSMarketQuery = (query) => {
  if (!query) return false;
  if (resolveUSStockFromMap(query)) return true;
  return /(美股|美指|夜盤|美東|美盤|美債|美聯儲|聯準會|降息幾碼|鮑爾|納斯達克|那斯達克|納指|那指|費半|標普|道瓊|美元)/i.test(query);
};

export const isCrossMarketQuery = (query) => {
  if (!query) return false;
  const hasUS = /(美股|美指|納指|那指|費半|標普|道瓊|輝達|美債)/i.test(query);
  const hasTW = /(台股|大盤|加權|台積電|外資|明天開盤|開盤會不會)/i.test(query);
  const hasRelation = /(影響|帶動|連動|拖累|波及|牽動|怎麼看明天|明天會怎樣)/i.test(query);
  return (hasUS && hasTW) || (hasUS && hasRelation);
};

// 常見熱門股代碼對應
const STOCK_NAME_MAP = {
  '台積電': '2330',
  '鴻海': '2317',
  '聯發科': '2454',
  '廣達': '2382',
  '大盤': 'IX0001',
  '加權指數': 'IX0001',
  '0050': '0050',
  '0056': '0056',
  '006208': '006208',
  '00919': '00919',
  '00929': '00929'
};

/**
 * 回覆 LINE 訊息 (使用 replyToken，不消耗每月的 200 則 Push 額度，完全免費)
 */
export const replyLineMessage = async (replyToken, text) => {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN || await import('./line.js').then(m => m.sendLineMessage ? null : null);
  // 直接透過 line.js 取得最新動態 token
  const { sendLineMessage } = await import('./line.js');
  // 從 line.js 獲取動態 token 支援
  const channelId = process.env.LINE_CHANNEL_ID || '2012651187';
  const channelSecret = process.env.LINE_CHANNEL_SECRET || 'a6841f1c4a39a3d52fb48b55a364ac16';

  let accessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!accessToken && channelId && channelSecret) {
    const params = new URLSearchParams();
    params.append('grant_type', 'client_credentials');
    params.append('client_id', channelId);
    params.append('client_secret', channelSecret);
    const res = await axios.post('https://api.line.me/v2/oauth/accessToken', params);
    accessToken = res.data.access_token;
  }

  if (!accessToken || !replyToken) return false;

  try {
    const res = await axios.post(
      'https://api.line.me/v2/bot/message/reply',
      {
        replyToken,
        messages: [{ type: 'text', text }]
      },
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`
        },
        timeout: 10000
      }
    );
    return res.status === 200;
  } catch (error) {
    logger.error('LINEReply', '回覆失敗: ' + (error.response?.data?.message || error.message));
    return false;
  }
};

/**
 * 分析群組使用者對機器人的提問，並產出高情商、大白話的解答
 */
import { resolveStock, extractDateHint } from '../../utils/stockResolver.js';
import { CAISHEN_JUDGMENT_RULES, CAISHEN_PERSONA, formatPushContextForChat, loadPushContext } from '../ai/caishenBear.js';

// 群組與個人對話上下文記憶池 (滑動視窗保留最近 8 則訊息 / 4 回合，60 分鐘有效，防止重複跳針)
const chatHistoryMap = new Map();
const MAX_HISTORY = 8;
const HISTORY_EXPIRE_MS = 60 * 60 * 1000;

/**
 * 判斷當前提問是否明確在追問上一話題的個股（只有明確代名詞或針對標的操作的動作，才繼承個股代碼）
 */
export const isExplicitStockFollowUp = (query) => {
  if (!query) return false;
  const q = query.trim();
  // 1. 明確包含代名詞：它、這檔、這支、這隻、這家、這檔股票、那它、那這檔、那這家
  const pronounRegex = /^(它|這[檔支隻]|那[這檔支隻]|這家|這檔股票|那它|那這[檔支隻]|那這家)/;
  // 2. 針對上一檔股票明確問後續操作動作（如：那停損看哪、那能追嗎、它現在、能加碼嗎、成本多少、要賣嗎、續抱嗎）
  const followUpActionRegex = /(那它|那這[檔支隻]|它現在|這檔現在|停損[看設]|目標[價點]|還能[追買加]|能追嗎|能買嗎|能進嗎|要賣嗎|要跑嗎|該跑嗎|該賣嗎|能抱嗎|續抱|成本多少|被套|套牢)/;
  return pronounRegex.test(q) || followUpActionRegex.test(q);
};

/**
 * 自行判斷：這句是不是在開玩笑／嘴砲／借錢貸款胡扯
 * 這類訊息絕對不要認真給股市分析或理財說教
 */
export const isCasualBanter = (query) => {
  if (!query) return false;
  const q = String(query).trim();

  // 明確認真問股，即使句子裡有「買」也不當玩笑
  const seriousStock = /(怎麼看|能不能[追買賣]|要不要[追買賣]|停損|停利|加碼|減碼|進場|出場|支撐|壓力|開盤|收盤|大盤|費半|納指|那指|標普|多頭|空頭|試撮|期貨|K線|走勢|漲跌)/i.test(q)
    && !/(借錢|借我|貸款|嘴砲|開玩笑|唬爛|哈哈|請吃飯|請客)/.test(q);
  if (seriousStock) return false;

  return /(借錢|借我|欠我|跟你借|周转|週轉|貸款|房貸|信貸|車貸|房子貸款|繳貸款|幫我付|贊助我|請我吃|請吃飯|請客|請我喝|分紅給我|嘴砲|開玩笑|唬爛|亂講|哈哈+|呵+|嘿嘿|笑死|幹嘛啦|唬我|逗你|年度獎金先借|年底五萬|中樂透|發財夢|娶老婆|結婚要請|生小孩借錢)/i.test(q);
};

const casualBanterFallback = (query, senderName = '') => {
  const honor = /和順|星森/i.test(senderName) ? '和順老闆，' : '';
  if (/借錢|借我|欠我|跟你借|周转|週轉|贊助|幫我付/i.test(query)) {
    return `${honor}哈哈先別，我這也是紙上富貴，真要借錢我只能請你喝珍奶精神支持。`;
  }
  if (/貸款|房貸|信貸|車貸|房子貸款|繳貸款/i.test(query)) {
    return `${honor}貸款這題我不敢亂認真算給你，當嘴砲聊就好，真要辦還是問銀行比較準。`;
  }
  if (/請吃飯|請客|請我喝|分紅/i.test(query)) {
    return `${honor}可以啊，等你先賺到再回來兌現，我這先記小本本。`;
  }
  return `${honor}知道你在玩啦，我就不一本正經回答了。有正事再叫我。`;
};

/** 美股／台股共用：依漲跌幅給明確可追判斷（兩邊同一套） */
const callByChangePct = (changePct) => {
  const pct = parseFloat(changePct) || 0;
  if (pct >= 1.5) return '我偏多，可以追／可以跟。';
  if (pct >= 0.3) return '我偏多，可以逢回接。';
  if (pct <= -1.5) return '我偏保守，先別追。';
  if (pct <= -0.3) return '偏弱一點，先看半小時再决定。';
  return '整理中，先看半小時再选边，不是預設不能追。';
};

const ETF_MOVE_HINTS = {
  QQQM: '多半跟納指／大型科技股連動',
  QQQ: '多半跟納指科技股連動',
  TQQQ: '納指 Triple 槓桿，跟科技股波動放大',
  SQQQ: '納指反向槓桿，科技股弱它往往偏強',
  EWT: '追蹤台股，常跟台積電／加權走勢連動',
  SPY: '跟標普 500 連動',
  VOO: '跟標普 500 連動',
  IWM: '跟美股小型股連動',
  SOXX: '跟美股半導體族群連動',
  SMH: '跟美股半導體族群連動',
  TSM: '台積電 ADR，常跟費半／台股權值氣氛連動',
  NVDA: '輝達本身與 AI／半導體情緒連動很重',
  AMD: '超微多半跟 AI／半導體情緒連動',
  AVGO: '博通多半跟 AI／半導體供應鏈連動',
  '0050': '追蹤台股大型權值，常跟台積電／加權連動',
  '006208': '追蹤台股大型權值，常跟台積電／加權連動',
  '0056': '高股息選股，常跟金融／傳產息收股氣氛連動'
};

const STOCK_ALIASES = {
  '2330': ['台積電', 'TSMC'],
  '2317': ['鴻海', '富士康'],
  '2454': ['聯發科'],
  '2303': ['聯電'],
  '2382': ['廣達'],
  '3711': ['日月光'],
  '6669': ['緯穎'],
  '3034': ['聯詠'],
  '2308': ['台達電'],
  '2881': ['富邦金'],
  '2882': ['國泰金'],
  '2891': ['中信金'],
  TSM: ['台積電', 'TSMC'],
  NVDA: ['輝達', 'NVIDIA'],
  AAPL: ['蘋果', 'Apple'],
  TSLA: ['特斯拉', 'Tesla'],
  AMD: ['超微'],
  AVGO: ['博通'],
  META: ['Meta', '臉書'],
  GOOGL: ['谷歌', 'Google', 'Alphabet'],
  AMZN: ['亞馬遜', 'Amazon'],
  QQQM: ['納指', '那斯達克', 'QQQ'],
  QQQ: ['納指', '那斯達克'],
  EWT: ['台股', '台灣', '加權'],
  SOXX: ['費半', '半導體'],
  SPY: ['標普', 'S&P']
};

const withTimeout = (promise, ms = 2800) =>
  Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);

const cleanNewsTitle = (raw = '') => {
  let t = String(raw).replace(/\s+/g, ' ').trim();
  t = t.replace(/\s*[-|｜]\s*[^-|｜]{2,20}$/, '').trim(); // 去掉「 - 來源」
  t = t.replace(/^(【[^】]+】)+/, '').trim();
  return t;
};

const nameTokensForMatch = (symbol, name) => {
  const sym = String(symbol || '').toUpperCase().replace(/^\^/, '');
  const tokens = new Set([sym]);
  const aliases = STOCK_ALIASES[sym] || [];
  aliases.forEach((a) => tokens.add(String(a).toUpperCase()));
  const rawName = String(name || '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/ADR|ETF|Inc\.?|Corp\.?|株式会社/gi, ' ')
    .trim();
  if (rawName) {
    tokens.add(rawName.toUpperCase());
    // 中文名常見前 2~4 字也當關鍵
    const zh = rawName.match(/[\u4e00-\u9fff]{2,6}/g) || [];
    zh.forEach((z) => tokens.add(z.toUpperCase()));
  }
  return [...tokens].filter((t) => t && t.length >= 2);
};

/** 新聞相關性評分：寧可不用，也不亂抓無關標題 */
const scoreNewsForMove = (item, { symbol, name, changePct }) => {
  const title = cleanNewsTitle(item?.title || item?.summary || '');
  if (!title || title.length < 6) return { score: -99, title: '' };
  if (/鏈文|加密貨幣|虛擬貨幣|比特幣|BTC|以太坊/.test(title)) return { score: -99, title };

  const text = `${title} ${item?.summary || ''}`.toUpperCase();
  const tokens = nameTokensForMatch(symbol, name);
  const hitToken = tokens.some((t) => text.includes(t));
  const pct = parseFloat(changePct) || 0;
  const up = pct >= 0;

  let score = 0;
  if (hitToken) score += 6;
  else score -= 4; // 沒點名個股／別名，先扣
  if (item?.titleWithKwd) score += 2;
  if (/台股新聞|美股雷達|財經/.test(item?.categoryName || '')) score += 1;

  // 時間：越新越好（ISO 或 unix）
  let publishedMs = 0;
  if (item?.publishedAt) {
    publishedMs = typeof item.publishedAt === 'number'
      ? (item.publishedAt < 1e12 ? item.publishedAt * 1000 : item.publishedAt)
      : Date.parse(item.publishedAt) || 0;
  } else if (item?.pubDate) {
    publishedMs = Date.parse(item.pubDate) || 0;
  }
  if (publishedMs) {
    const ageH = (Date.now() - publishedMs) / 3600000;
    if (ageH <= 12) score += 3;
    else if (ageH <= 36) score += 2;
    else if (ageH <= 72) score += 1;
    else if (ageH > 24 * 14) score -= 3; // 太舊當歷史稿
    else score -= 2;
  }

  const bullish = /(漲|上攻|亮燈|利多|創高|強勢|大漲|狂飆|急彈|噴出|看好|超預期|調升|重返|收高)/.test(title);
  const bearish = /(跌|重挫|利空|殺盤|破底|疲弱|大跌|暴跌|下修|調降|警戒|暫停|罰|衰退|收黑)/.test(title);
  if (up && bullish) score += 2;
  if (!up && bearish) score += 2;
  if (up && bearish && !bullish) score -= 2;
  if (!up && bullish && !bearish) score -= 2;

  // 明顯是別檔／空泛盤勢、又沒點名本標的 → 再扣
  if (!hitToken && /(加權|台股收|美股收|三大法人|盤中速報|今日焦點)/.test(title)) score -= 2;

  return { score, title };
};

const pickBestMoveNews = (list, ctx) => {
  if (!Array.isArray(list) || list.length === 0) return null;
  let best = null;
  for (const item of list) {
    const scored = scoreNewsForMove(item, ctx);
    if (!best || scored.score > best.score) best = scored;
  }
  // 門檻：至少要有一定相關，避免「大概和無關標題有關」
  if (!best || best.score < 4) return null;
  let t = best.title;
  if (t.length > 36) t = `${t.slice(0, 36)}…`;
  return t;
};

const structuralMoveReason = ({ changePct, high, low, price }) => {
  const pct = parseFloat(changePct) || 0;
  const abs = Math.abs(pct);
  const up = pct >= 0;
  const p = parseFloat(price);
  const hi = parseFloat(high);
  const lo = parseFloat(low);
  let rangeBit = '';
  if (Number.isFinite(p) && Number.isFinite(hi) && Number.isFinite(lo) && hi > lo) {
    const nearHigh = (hi - p) / (hi - lo) <= 0.2;
    const nearLow = (p - lo) / (hi - lo) <= 0.2;
    if (up && nearHigh) rangeBit = '靠近今日高點，';
    else if (!up && nearLow) rangeBit = '靠近今日低點，';
    else if (up && nearLow) rangeBit = '從低檔拉回，';
    else if (!up && nearHigh) rangeBit = '高檔回落，';
  }

  if (abs >= 3) {
    return up
      ? `${rangeBit}短線波動偏大（+${abs.toFixed(2)}%），買盤火力明顯，先確認量能能不能續住。`
      : `${rangeBit}短線波動偏大（${pct.toFixed(2)}%），賣壓不輕，先看有沒有止穩量。`;
  }
  if (abs >= 1) {
    return up
      ? `${rangeBit}個股動能偏強，比較像跟著資金／族群一起走，不是純噪音。`
      : `${rangeBit}個股動能偏弱，比較像資金撤退或族群轉弱，先看半小時結構。`;
  }
  if (abs >= 0.3) {
    return up
      ? `${rangeBit}小幅偏多，偏「跟盤／微幅資金移動」，暫時看不到很強的單一催化。`
      : `${rangeBit}小幅偏弱，偏「跟盤消化」，暫時看不到很強的單一利空標題。`;
  }
  return '幾乎平盤整理，消息面沒有很明確的單日催化，先看量價選邊。';
};

/** 抓一句漲跌原因：相關新聞優先，ETF／結構次之；無關標題寧可不引用 */
const buildMoveReason = async ({ symbol, name, changePct, isUS = false, high, low, price }) => {
  const pct = parseFloat(changePct) || 0;
  const up = pct >= 0;
  const sym = String(symbol || '').toUpperCase().replace(/^\^/, '');
  const shortName = String(name || '').replace(/\(.*?\)/g, '').trim();
  const ctx = { symbol: sym, name: shortName || name, changePct: pct };

  let bestTitle = null;
  try {
    const tasks = [];
    const aliases = STOCK_ALIASES[sym] || [];
    const alias0 = aliases[0] || '';
    // 組合查詢比單查代號準（鉅亨 search 對純 2330 常飄題）
    const combo = [sym, shortName || alias0].filter(Boolean).join(' ').trim();

    if (isUS || /^[A-Z]/.test(sym)) {
      tasks.push(withTimeout(fetchNewsForStock(sym, shortName || sym), 2800));
      tasks.push(withTimeout(fetchNewsByTicker(combo || sym, 8), 2800));
      if (shortName && shortName !== sym) {
        tasks.push(withTimeout(fetchNewsByTicker(shortName, 5), 2800));
      }
    } else {
      tasks.push(withTimeout(fetchNewsByTicker(combo || sym, 8), 2800));
      if (shortName) tasks.push(withTimeout(fetchNewsByTicker(shortName, 5), 2800));
      else if (alias0) tasks.push(withTimeout(fetchNewsByTicker(`${sym} ${alias0}`, 5), 2800));
    }
    const batches = await Promise.all(tasks);
    const merged = [];
    const seen = new Set();
    for (const arr of batches) {
      if (!Array.isArray(arr)) continue;
      for (const item of arr) {
        const key = cleanNewsTitle(item?.title || '');
        if (!key || seen.has(key)) continue;
        seen.add(key);
        merged.push(item);
      }
    }
    bestTitle = pickBestMoveNews(merged, ctx);
  } catch (e) {
    // ignore
  }

  if (bestTitle) {
    return up
      ? `偏漲，較貼近的消息是「${bestTitle}」。`
      : `偏跌，較貼近的消息是「${bestTitle}」。`;
  }

  const hint = ETF_MOVE_HINTS[sym];
  if (hint) {
    const struct = Math.abs(pct) >= 0.3
      ? (up ? '這一輪跟著走強。' : '這一輪跟著回檔。')
      : '今天波幅不大，先當連動觀察。';
    return `${hint}；${struct}`;
  }

  return structuralMoveReason({ changePct: pct, high, low, price });
};

/** 美股／台股共用短回：報價 + 漲跌原因 + 能不能追 */
const buildTickerSnapReply = async ({ symbol, name, price, changePct, currency, isUS = false, high, low }) => {
  const reason = await buildMoveReason({ symbol, name, changePct, isUS, high, low, price });
  const pct = parseFloat(changePct) || 0;
  const sign = pct >= 0 ? '+' : '';
  return `${symbol}（${name || symbol}）現報 ${price} ${currency}（${sign}${pct.toFixed(2)}%）。${reason}${callByChangePct(pct)}`;
};

const isTickerOnlyQuery = (query) => {
  const q = String(query || '').replace(/\s+/g, '');
  return /^[\^]?[A-Za-z]{1,5}\??$/i.test(q) || /^\d{4,6}\??$/.test(q);
};

export const getConversationHistory = (sessionId) => {
  if (!sessionId) return [];
  const history = chatHistoryMap.get(sessionId) || [];
  const now = Date.now();
  const activeHistory = history.filter(item => now - item.timestamp < HISTORY_EXPIRE_MS);
  chatHistoryMap.set(sessionId, activeHistory);
  return activeHistory;
};

export const saveConversationTurn = (sessionId, userText, replyText, senderName = '群組朋友', stockSymbol = null, stockName = null) => {
  if (!sessionId) return;
  const history = getConversationHistory(sessionId);
  history.push({ role: 'user', name: senderName, text: userText, timestamp: Date.now(), stockSymbol, stockName });
  history.push({ role: 'assistant', name: '財神熊', text: replyText, timestamp: Date.now(), stockSymbol, stockName });
  if (history.length > MAX_HISTORY) {
    history.splice(0, history.length - MAX_HISTORY);
  }
  chatHistoryMap.set(sessionId, history);
};

const userProfileCache = new Map();

// 群組最新上傳圖片快取 (sessionId -> { imageBuffer, timestamp })
const recentGroupImages = new Map();
// 群組最近 @財神熊 標註記錄 (sessionId -> { timestamp, text })
const recentGroupMentions = new Map();

async function getUserDisplayName(groupId, userId) {
  if (!userId) return '群組朋友';
  if (userProfileCache.has(userId)) return userProfileCache.get(userId);

  try {
    const channelId = process.env.LINE_CHANNEL_ID || '2012651187';
    const channelSecret = process.env.LINE_CHANNEL_SECRET || 'a6841f1c4a39a3d52fb48b55a364ac16';
    let accessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
    if (!accessToken && channelId && channelSecret) {
      const params = new URLSearchParams();
      params.append('grant_type', 'client_credentials');
      params.append('client_id', channelId);
      params.append('client_secret', channelSecret);
      const res = await axios.post('https://api.line.me/v2/oauth/accessToken', params);
      accessToken = res.data?.access_token;
    }

    if (accessToken) {
      const url = groupId
        ? `https://api.line.me/v2/bot/group/${groupId}/member/${userId}`
        : `https://api.line.me/v2/bot/profile/${userId}`;
      const res = await axios.get(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 2500
      });
      if (res.data?.displayName) {
        userProfileCache.set(userId, res.data.displayName);
        return res.data.displayName;
      }
    }
  } catch (e) {
    // 忽略異常
  }
  return '群組朋友';
}

/**
 * 專屬尊稱處理（當發問者是和順時，回覆一律以「和順老闆」開頭，且絕對嚴禁洩漏「星森」字眼）
 */
export const applyHonorific = (text, senderName = '') => {
  if (!text) return text;

  // ⚠️【核心保密防護】：徹底過濾「星森」任何字眼，群組一律只能叫「和順老闆」，絕不可洩漏「星森」！
  text = text.replace(/星森[董董事長]*/g, '和順老闆');
  text = text.replace(/星森/g, '和順');

  if (/和順|星森/i.test(senderName)) {
    if (!text.startsWith('和順老闆')) {
      text = text.replace(/^(和順[，,！!~～\s]*|星森[董董事長]*[，,！!~～\s]*)/, '');
      return `和順老闆，${text.trim()}`;
    }
  }
  return text;
};

/**
 * 分析群組使用者對機器人的提問，並產出高情商、大白話的解答 (支援連續對話話題記憶)
 */
export const processUserQuestion = async (userText, sessionId = 'default', senderName = '群組朋友') => {
  const reply = await _processUserQuestionRaw(userText, sessionId, senderName);
  return applyHonorific(reply, senderName);
};

const _processUserQuestionRaw = async (userText, sessionId = 'default', senderName = '群組朋友') => {
  // 將可能帶有星森的發問者名稱直接正規化為「和順老闆」，徹底絕跡私下備註
  let cleanSenderName = senderName;
  if (/和順|星森/i.test(cleanSenderName)) {
    cleanSenderName = '和順老闆';
  }

  // 1. 去除 @提及 標籤（精確移除 @財神熊、@bot、@我，支援文字黏在後面，如 @財神熊房子貸款也要買）
  let cleanQuery = userText
    .replace(/@\s*財神熊/gi, '')
    .replace(/@\s*我/gi, '')
    .trim();
  if (cleanQuery.startsWith('@')) {
    cleanQuery = cleanQuery.replace(/^@\S+\s*/, '').trim();
  }
  if (!cleanQuery) {
    return '老闆您好！有什麼股市問題想問我嗎？例如：\n• @我 2330 怎麼看？\n• @我 大盤今天還能追嗎？\n• @我 006208 能加碼嗎？';
  }

  // 1.5 玩笑／嘴砲／借錢貸款：不要認真給股市分析（使用者明確要求自行判斷）
  const casualBanter = isCasualBanter(cleanQuery);
  if (casualBanter && process.env.GEMINI_API_KEY) {
    try {
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const isHeshun = /和順|星森/i.test(senderName) || /和順/.test(cleanQuery);
      const prompt = `${CAISHEN_PERSONA}
群組朋友【${cleanSenderName}】在開玩笑／嘴砲：「${cleanQuery}」

【最高優先】這不是認真問股、也不是要你做貸款／借錢規劃。
請用 1～2 句（約 15～40 字）輕鬆、正常、不嗆人地回；可以微笑帶過，絕對不要分析大盤、個股、進場點，也不要說教理財。
${isHeshun ? '開頭可稱呼「和順老闆，」。嚴禁出現「星森」。' : ''}`;
      const models = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite'];
      for (const modelName of models) {
        try {
          const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: { temperature: 0.7 }
          });
          const res = await model.generateContent(prompt);
          const text = res.response.text().trim();
          if (text) {
            saveConversationTurn(sessionId, cleanQuery, text, senderName, null, null);
            return text;
          }
        } catch (e) {
          logger.warn('LINEReply', `玩笑回覆模型 ${modelName} 失敗: ` + e.message);
        }
      }
    } catch (e) {
      logger.warn('LINEReply', '玩笑回覆失敗，改本地短回: ' + e.message);
    }
    const local = casualBanterFallback(cleanQuery, senderName);
    saveConversationTurn(sessionId, cleanQuery, local, senderName, null, null);
    return local;
  }
  if (casualBanter) {
    const local = casualBanterFallback(cleanQuery, senderName);
    saveConversationTurn(sessionId, cleanQuery, local, senderName, null, null);
    return local;
  }

  // 2. 檢索上下文話題記憶（支援延續討論，同時嚴防自己跟自己跳針重複）
  const recentHistory = getConversationHistory(sessionId);
  let historyContext = '';
  let antiRepeatDirective = '';
  let lastMentionedStock = null;

  if (recentHistory.length > 0) {
    const historyLines = recentHistory.map(item => `- ${item.name}: ${item.text}`).join('\n');
    historyContext = `\n【最近群組對話話題脈絡】（僅供理解上下文；若使用者提問轉換話題，請以當前最新問題為主）：\n${historyLines}\n`;

    const recentBotReplies = recentHistory
      .filter(item => item.role === 'assistant')
      .map((item, idx) => `${idx + 1}. ${item.text}`);
    if (recentBotReplies.length > 0) {
      antiRepeatDirective = `\n【⚠️ 你最近幾則已經講過的回覆（最高禁令：絕對禁止重複裡面的用詞、比喻、新聞梗或結尾建議！）】：\n${recentBotReplies.join('\n')}\n👉 如果上一則已經講過的新聞（例如川普關稅）或建議（例如現金為王），這則【絕對不能再重複講】，除非使用者明確追問那件事！\n`;
    }

    // 找出上一話題中討論的股票（備用參考）
    for (let i = recentHistory.length - 1; i >= 0; i--) {
      if (recentHistory[i].stockSymbol) {
        lastMentionedStock = { symbol: recentHistory[i].stockSymbol, name: recentHistory[i].stockName };
        break;
      }
    }
  }

  // 3. 自動識別個股代碼或標的（美股與台股雙引擎；美股支援 Yahoo 動態代號）
  const isCross = isCrossMarketQuery(cleanQuery);
  // 先動態解析美股代號（含對照表 + Yahoo 驗證）；成功就視為美股提問
  const resolvedUS = await resolveUSStockAsync(cleanQuery);
  const isUS = Boolean(resolvedUS) || isUSMarketQuery(cleanQuery);

  let detectedSymbol = null;
  let stockName = '';
  let isUSStock = false;
  let isInheritedStock = false;
  let resolved = null;

  // 日期語意（如「1201多頭回歸」= 12/01，绝不是味全 1201）
  const dateHint = extractDateHint(cleanQuery);
  let dateHintDirective = '';
  if (dateHint) {
    dateHintDirective = `\n【⚠️ 日期辨識（最高優先）】：使用者訊息中的「${dateHint.raw}」是日期 ${dateHint.label}${dateHint.isToday ? '（就是今天）' : ''}，【絕對不是】台股股票代號！禁止提到味全或任何把 ${dateHint.raw} 當股號的個股分析！請依日期＋後面策略／盤勢用語回答。\n`;
  }

  if (resolvedUS) {
    detectedSymbol = resolvedUS.symbol;
    stockName = resolvedUS.name;
    isUSStock = true;
  } else if (!isUS) {
    resolved = await resolveStock(cleanQuery);
    if (resolved) {
      detectedSymbol = resolved.symbol;
      stockName = resolved.name;
    }
  }

  // ⚠️【核心防護】：只有當問題未提及個股，且明確使用代名詞或追問操作（如「它停損看哪」、「那能追嗎」）時，才繼承上一檔股票！
  if (!detectedSymbol && lastMentionedStock && isExplicitStockFollowUp(cleanQuery)) {
    detectedSymbol = lastMentionedStock.symbol;
    stockName = lastMentionedStock.name;
    isInheritedStock = true;
    isUSStock = /^[A-Z\^]{1,6}$/.test(detectedSymbol) && !/^\d{4,6}$/.test(detectedSymbol);
  }

  // 取得即時行情數據（美股用 Yahoo Finance，台股用 Fugle）
  let quoteInfo = '';
  let currentQuote = null;
  let usQuote = null;

  if (detectedSymbol) {
    if (isUSStock || resolvedUS) {
      try {
        usQuote = resolvedUS?.quote || await fetchYahooQuoteCached(detectedSymbol);
        if (usQuote) {
          const price = usQuote.regularMarketPrice || 0;
          const change = parseFloat(usQuote.regularMarketChange || 0);
          const changePct = parseFloat(usQuote.regularMarketChangePercent || 0);
          const sign = change >= 0 ? '+' : '';
          const unit = detectedSymbol.startsWith('^') ? '點' : '美元';
          const ma50 = usQuote.fiftyDayAverage ? `，50日線 ${usQuote.fiftyDayAverage.toFixed(2)}` : '';
          const ma200 = usQuote.twoHundredDayAverage ? `，200日線 ${usQuote.twoHundredDayAverage.toFixed(2)}` : '';
          const hi52 = usQuote.fiftyTwoWeekHigh ? `，52週高 ${usQuote.fiftyTwoWeekHigh.toFixed(2)}` : '';
          quoteInfo = `\n【${detectedSymbol} ${stockName} 美股即時數據】：現報 ${price} ${unit} (${sign}${change.toFixed(2)} / ${sign}${changePct.toFixed(2)}%)，今日高低 ${usQuote.regularMarketDayLow || price} ~ ${usQuote.regularMarketDayHigh || price}${ma50}${ma200}${hi52}`;
        }
      } catch (e) {
        logger.warn('LINEReply', `查詢美股報價 ${detectedSymbol} 失敗: ` + e.message);
      }
    } else if (detectedSymbol !== 'IX0001') {
      try {
        currentQuote = await getQuote(detectedSymbol);
        if (currentQuote) {
          const price = currentQuote.closePrice || currentQuote.lastPrice || 0;
          const change = parseFloat(currentQuote.change || 0);
          const changePct = parseFloat(currentQuote.changePercent || 0);
          const sign = change >= 0 ? '+' : '';
          const name = stockName || currentQuote.name || detectedSymbol;
          const high = currentQuote.highPrice || price;
          const low = currentQuote.lowPrice || price;
          const vol = currentQuote.total?.tradeVolume ? `，成交量 ${Math.round(currentQuote.total.tradeVolume / 1000)}k 張` : '';
          quoteInfo = `\n【${detectedSymbol} ${name} 台股即時數據】：成交價 NT$ ${price} (${sign}${change} / ${sign}${changePct}%)，今日高低 ${low} ~ ${high}${vol}`;
        }
      } catch (e) {
        logger.warn('LINEReply', `查詢台股報價 ${detectedSymbol} 失敗: ` + e.message);
      }
    }
  }

  // 短問代號（美股「EWT?」／台股「2330?」同一套）：報價＋漲跌原因＋能不能追
  if (detectedSymbol && isTickerOnlyQuery(cleanQuery)) {
    if (usQuote) {
      const price = usQuote.regularMarketPrice || 0;
      const changePct = parseFloat(usQuote.regularMarketChangePercent || 0);
      const text = await buildTickerSnapReply({
        symbol: detectedSymbol,
        name: stockName,
        price,
        changePct,
        currency: detectedSymbol.startsWith('^') ? '點' : '美元',
        isUS: true,
        high: usQuote.regularMarketDayHigh,
        low: usQuote.regularMarketDayLow
      });
      saveConversationTurn(sessionId, cleanQuery, text, senderName, detectedSymbol, stockName);
      return text;
    }
    if (currentQuote) {
      const price = currentQuote.closePrice || currentQuote.lastPrice || 0;
      const changePct = parseFloat(currentQuote.changePercent || 0);
      if (price > 0) {
        const text = await buildTickerSnapReply({
          symbol: detectedSymbol,
          name: stockName || currentQuote.name,
          price,
          changePct,
          currency: '元',
          isUS: false,
          high: currentQuote.highPrice,
          low: currentQuote.lowPrice
        });
        saveConversationTurn(sessionId, cleanQuery, text, senderName, detectedSymbol, stockName);
        return text;
      }
    }
  }

  // 計算台灣當地時間與台股開盤狀態（防止 08:40 盤前把昨收當成盤中在動）
  const twNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Taipei' }));
  const twHH = twNow.getHours();
  const twMM = twNow.getMinutes();
  const twTimeStr = `${String(twHH).padStart(2, '0')}:${String(twMM).padStart(2, '0')}`;
  const isTwPreMarket = twHH < 9;
  const isTwPostMarket = twHH > 13 || (twHH === 13 && twMM >= 30);
  const marketStatusStr = isTwPreMarket
    ? `現在台灣時間 ${twTimeStr}（台股尚未開盤，09:00 才開盤！下方加權指數是「昨日收盤基準」，千萬不能說今天盤中死守不動！）`
    : isTwPostMarket
      ? `現在台灣時間 ${twTimeStr}（台股今日已收盤）`
      : `現在台灣時間 ${twTimeStr}（台股盤中交易時段）`;

  // 取得大盤數據（美股提問抓那斯達克，台股提問抓加權指數，跨市場提問抓兩者；絕對不把台股大盤強塞給美股提問！）
  let marketInfo = '';
  if (isUS && !isCross) {
    // 專屬美股大盤行情（那斯達克）
    try {
      const nasdaqQuote = await yahooFinance.quote('^IXIC');
      if (nasdaqQuote) {
        const nPrice = nasdaqQuote.regularMarketPrice || 0;
        const nChangePct = parseFloat(nasdaqQuote.regularMarketChangePercent || 0).toFixed(2);
        const nSign = parseFloat(nChangePct) >= 0 ? '+' : '';
        marketInfo = `\n【當前美股那斯達克即時行情】：現報 ${nPrice} 點 (${nSign}${nChangePct}%)。`;
      }
    } catch (e) {}
  } else if (!isUS) {
    // 純台股提問：台股加權指數（盤前加抓小那斯達克期貨 NQ=F 作為今晨風向）
    try {
      const [marketQuote, nqQuote] = await Promise.all([
        getQuote('IX0001').catch(() => null),
        isTwPreMarket ? yahooFinance.quote('NQ=F').catch(() => null) : Promise.resolve(null)
      ]);
      if (marketQuote) {
        const livePrice = marketQuote.closePrice || marketQuote.lastPrice || marketQuote.previousClose || 0;
        const prevPrice = marketQuote.previousClose || marketQuote.closePrice || marketQuote.lastPrice || 0;
        const mChange = parseFloat(marketQuote.change || 0);
        const mChangePct = parseFloat(marketQuote.changePercent || 0);
        const mSign = mChange >= 0 ? '+' : '';
        const mHigh = marketQuote.highPrice || livePrice;
        if (isTwPreMarket) {
          const nqPct = nqQuote ? parseFloat(nqQuote.regularMarketChangePercent || 0).toFixed(2) : null;
          const nqSign = nqPct !== null && parseFloat(nqPct) >= 0 ? '+' : '';
          const nqStr = nqPct !== null ? `；今晨亞洲盤小那期貨 (NQ=F) 現報 ${nqQuote.regularMarketPrice} (${nqSign}${nqPct}%)` : '';
          marketInfo = `\n【台股昨收基準（注意：現在尚未開盤！）】：加權指數昨收 ${prevPrice} 點${nqStr}。`;
        } else {
          marketInfo = `\n【當前台股大盤真實行情】：加權指數現報 ${livePrice} 點 (${mSign}${mChange} / ${mSign}${mChangePct}%)，今日高點 ${mHigh} 點。`;
        }
      }
    } catch (e) {}
  } else {
    // 跨市場提問（問美股對台股的連動與影響）
    try {
      const [marketQuote, nasdaqQuote] = await Promise.all([
        getQuote('IX0001').catch(() => null),
        yahooFinance.quote('^IXIC').catch(() => null)
      ]);
      const parts = [];
      if (marketQuote) {
        const mPrice = marketQuote.closePrice || marketQuote.lastPrice || 0;
        const mChangePct = parseFloat(marketQuote.changePercent || 0);
        const mSign = mChangePct >= 0 ? '+' : '';
        parts.push(`台股加權指數現報 ${mPrice} 點 (${mSign}${mChangePct}%)`);
      }
      if (nasdaqQuote) {
        const nPrice = nasdaqQuote.regularMarketPrice || 0;
        const nChangePct = parseFloat(nasdaqQuote.regularMarketChangePercent || 0).toFixed(2);
        const nSign = parseFloat(nChangePct) >= 0 ? '+' : '';
        parts.push(`美股那斯達克現報 ${nPrice} 點 (${nSign}${nChangePct}%)`);
      }
      if (parts.length > 0) {
        marketInfo = `\n【美股與台股跨市場即時行情】：${parts.join('，')}。`;
      }
    } catch (e) {}
  }

  // 取得當前市場即時重大焦點新聞（嚴格把關：問個股就精準查該個股新聞，問大盤原因才看頭條，問名詞則不帶入無關新聞！）
  let newsContext = '';
  const isAskingMarketReasonOrNews = /(為什麼|為何|怎麼[會漲跌殺崩噴]|發生什麼|什麼事|原因|消息|新聞|利空|利多|事件|盤勢|大盤怎麼|美股怎麼|台股怎麼|川普|關稅|聯準會|fed|降息|升息)/i.test(cleanQuery);

  if (detectedSymbol && detectedSymbol !== 'IX0001' && !isAskingMarketReasonOrNews) {
    try {
      const shortName = (stockName || '').replace(/\s*\(.*?\)/g, '').trim();
      const symBase = detectedSymbol.replace(/^\^/, '');
      const tickerNews = await fetchNewsByTicker(shortName || symBase, 4);
      if (tickerNews && tickerNews.length > 0) {
        const newsLines = tickerNews.map(h => `- ${h.title}`).join('\n');
        newsContext = `\n【${shortName || symBase} 最新即時個股新聞（查證資料用）】：\n${newsLines}\n`;
      }
    } catch (e) {
      // 忽略個股新聞獲取失敗
    }
  } else if (isAskingMarketReasonOrNews) {
    try {
      const headlines = await fetchTopHeadlines(10);
      if (headlines && headlines.length > 0) {
        const newsLines = headlines.slice(0, 6).map(h => `- ${h.title}`).join('\n');
        newsContext = `\n【今日即時新聞參考（僅供參考，若上一則已提過或與問題無關請勿重複）】：\n${newsLines}\n`;
      }
    } catch (e) {
      // 忽略新聞獲取失敗
    }
  }

  // 4. AI 智慧分析生成回答（完全廢除人工死規則，由 Gemini 幾千億參數大腦自行理解語意與意圖！）
  if (process.env.GEMINI_API_KEY) {
    try {
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const candidateModels = [
        'gemini-3.5-flash-lite',
        'gemini-flash-lite-latest',
        'gemini-3.1-flash-lite'
      ];

      const isHeshun = /和順|星森/i.test(senderName) || /和順/.test(cleanQuery);

      const honorificDirective = isHeshun ? `
【發問者專屬稱呼（最高核心保密規則）】：
發問朋友是【和順老闆】：
👉 開頭第一句一律稱呼「和順老闆，」，維持敬重專業、客觀穩健、如好友操盤手一般的交流。
⚠️【最高禁令】：全世界只有稱呼他「和順老闆」！絕對嚴禁出現「星森」、「星森董事長」任何字眼（這是在個人手機上的私下備註，如果講出來會穿幫被罵！絕對嚴禁講「星森」）！` : '';

      // 讀取稍早推播口徑，讓群組問答跟推播是同一個人
      const pushCtx = await loadPushContext();
      const pushContextDirective = formatPushContextForChat(pushCtx);

      const prompt = `${CAISHEN_PERSONA}
${CAISHEN_JUDGMENT_RULES}
【雙料核心實力】：台股、美股雙修，群裡朋友兩邊都要操作。你主動推播跟被 @ 回答必須同一口徑，不能像兩個不同的人。
群組朋友【${cleanSenderName}】發問：「${cleanQuery}」
【時間與盤面狀態】：${marketStatusStr}
${dateHintDirective}
${pushContextDirective}
${historyContext}
${antiRepeatDirective}
${newsContext}
${marketInfo}
${quoteInfo}
${honorificDirective}

【角色設定與語氣原則】：
講話風格：自然、正常、溫和穩重（道地台灣繁體口語），清楚好懂即可。
像群裡好溝通的朋友在提醒，不要嗆、不要兇、不要嘲諷、不要喊盤流氓腔。
也要跟你稍早推播的「財神熊」是同一人，不能推播偏多、聊天又突然改口偏空（除非即時數據已翻）。

🎯【回覆指令（精確回答使用者的問題核心，問什麼答什麼！）】：

1. 💡【問專有名詞、財經新聞、市場術語或報告解讀】：
   - 用白話把名詞／機制講清楚，以及對盤面的實務影響。
   - 問什麼答什麼，不要硬塞無關新聞湊字數。
   - 一段話講完即可，不要加萬用操作套話。

2. 🔥【只有在明確問「大盤/個股為什麼大漲大跌、今天發生什麼事」時】：
   - 才參考新聞，點出可能原因；語氣平和，不要誇大恐嚇。
   - 上一則已講過的事件，換角度精簡帶過即可。

3. 🇺🇸【問美股】：專心美股本身；除非對方問連動，否則不要主動扯台股。
4. 🇹🇼【問台股】：聚焦加權、量能、籌碼與點位，語氣正常說明。
5. 🌐【問美股與台股連動】：才談 ADR／權值連動關係。

6. 【問二選一／多選一】：
   - 可以明確偏好（例如「我比較偏向 A」），再給 1～2 句溫和理由；不要用命令句逼人。

7. 🎯【問盤勢多空、後市、能不能追／買／賣】：
   - 給清楚看法，但用「我偏多／我偏保守／先看這個點位」這種正常說法。
   - 不要「今天直接買！」「先別買聽不懂嗎」這種太衝的語氣。
   - 若問何時進場，可給時間＋點位＋標的，但用建議口吻，不要下命令。
   - 結合上方即時數據說話；方向要明確，語氣要客氣。

8. 【日常閒聊】：簡短友善 1～2 句即可，不必硬扯股市。

9. 【玩笑／嘴砲／借錢／貸款／請客／唬爛】（最高優先，自行判斷）：
   - 只要語氣像在玩，就只回 1～2 句輕鬆話，絕對不要認真分析股市或做貸款／借錢規劃。
   - 例如「房子貸款也要買」「借我錢」「年底五萬」→ 當玩笑帶過，不要給進場建議。

❌【禁止】：
1. 不要重複上一則同樣開場／同樣新聞／同樣結尾。
2. 封殺口頭禪：現金為王、手腳別亂、分批撿便宜、打到骨折、當沙包、血流成河。
3. 封殺嗆人句：眼睛脫窗、你喝多了、聽不懂嗎、林北、你這咖、以及任何嘲諷。
4. 不要公文標題式【看漲】【看跌】；回覆約 40～90 字，像正常人打字。
5. 使用者開玩笑時，禁止一本正經長篇分析。`;

      const safetySettings = [
        { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE }
      ];

      let text = '';
      for (const modelName of candidateModels) {
        try {
          const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: { temperature: 0.55 },
            safetySettings
          });
          const res = await model.generateContent(prompt);
          text = res.response.text().trim();
          if (text) break;
        } catch (modelErr) {
          logger.warn('LINEReply', `模型 ${modelName} 呼叫異常: ` + modelErr.message);
        }
      }

      if (text) {
        // 只有當前問題確實有識別到個股（美股或台股），或是明確繼承追問時，才儲存股票標的；非個股提問絕不儲存股票標的！
        const stockToSave = (resolvedUS?.symbol || resolved?.symbol || isInheritedStock) ? detectedSymbol : null;
        const nameToSave = (resolvedUS?.name || resolved?.name || isInheritedStock) ? stockName : null;
        saveConversationTurn(sessionId, cleanQuery, text, senderName, stockToSave, nameToSave);
        return text;
      }
    } catch (err) {
      logger.warn('LINEReply', 'Gemini 呼叫流程異常: ' + err.message);
    }
  }

  // 5. 美股／台股共用兜底（Gemini 失敗也不能裝沒聽到；兩邊同一套判斷）
  if (detectedSymbol && usQuote) {
    const price = usQuote.regularMarketPrice || 0;
    if (price > 0) {
      const text = await buildTickerSnapReply({
        symbol: detectedSymbol,
        name: stockName,
        price,
        changePct: usQuote.regularMarketChangePercent,
        currency: detectedSymbol.startsWith('^') ? '點' : '美元',
        isUS: true
      });
      saveConversationTurn(sessionId, cleanQuery, text, senderName, detectedSymbol, stockName);
      return text;
    }
  }
  if (detectedSymbol && currentQuote) {
    const close = currentQuote.closePrice || currentQuote.lastPrice || 0;
    if (close > 0) {
      const text = await buildTickerSnapReply({
        symbol: detectedSymbol,
        name: stockName || currentQuote.name,
        price: close,
        changePct: currentQuote.changePercent,
        currency: '元',
        isUS: false
      });
      saveConversationTurn(sessionId, cleanQuery, text, senderName, detectedSymbol, stockName);
      return text;
    }
  }

  // 6. 生活瑣事 / 閒聊 / 玩笑本地兜底（絕不認真講股）
  if (isCasualBanter(cleanQuery) || /百家|賭|賭場|百家樂/i.test(cleanQuery)) {
    if (/百家|賭|賭場|百家樂/i.test(cleanQuery)) {
      return '這種我就不認真分析了，玩歸玩，真要靠這個致富機率太玄。';
    }
    return casualBanterFallback(cleanQuery, senderName);
  }

  // 7. 明確的股市提問本地兜底（避免「買／長」這種過寬關鍵字誤傷玩笑）
  if (/(消化賣壓|整理區間|還要多久|何時落底|還要震盪多久)/.test(cleanQuery)) {
    return `這波若在消化賣壓，常見要觀察約 1～2 週的量縮與站回均線；訊號沒出來前先續抱防守就好。`;
  }

  if (/(推薦什麼|買什麼好|大盤怎麼看|指數怎麼看|還能追嗎)/.test(cleanQuery)) {
    return `大盤若還在震盪，我偏保守不追高；比較穩的是分批看 006208／0056 這類，等站穩再加比較安心。`;
  }

  // 8. 非股票詢問的通用真人兜底（絕不再死板輸出股票定型文！）
  return '剛沒聽清楚，你是問盤，還是在跟我开玩笑？再說一次就好。';
};

/**
 * 下載 LINE 傳送的圖片二進制內容
 */
export const downloadLineImage = async (messageId) => {
  const channelId = process.env.LINE_CHANNEL_ID || '2012651187';
  const channelSecret = process.env.LINE_CHANNEL_SECRET || 'a6841f1c4a39a3d52fb48b55a364ac16';
  let accessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!accessToken && channelId && channelSecret) {
    const params = new URLSearchParams();
    params.append('grant_type', 'client_credentials');
    params.append('client_id', channelId);
    params.append('client_secret', channelSecret);
    const res = await axios.post('https://api.line.me/v2/oauth/accessToken', params);
    accessToken = res.data.access_token;
  }
  if (!accessToken) return null;

  try {
    const res = await axios.get(`https://api-data.line.me/v2/bot/message/${messageId}/content`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      responseType: 'arraybuffer',
      timeout: 15000
    });
    return res.data;
  } catch (err) {
    logger.error('LINEReply', `下載圖片 ${messageId} 失敗: ` + err.message);
    return null;
  }
};

/**
 * 圖片多模態 AI 分析 (K線圖、對帳單、庫存損益截圖，以及生活照日常嘴砲)
 */
export const processUserImage = async (imageBuffer, userQuery = '') => {
  if (process.env.GEMINI_API_KEY) {
    try {
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const candidateModels = [
        'gemini-3.1-flash-lite',
        'gemini-3.5-flash-lite',
        'gemini-flash-lite-latest'
      ];

      const prompt = `你是 LINE 群組裡語氣正常、好溝通的盤勢顧問「財神熊」。
群組朋友傳了一張圖片，並叫你看圖${userQuery ? `，他說：「${userQuery}」` : ''}。
語氣溫和，不要嗆、不要嘲諷。

【情境一：日常生活照片（非股票）】：
👉 用 1~2 句友善、輕鬆的話回覆即可（約 20~40 字），不要說教、不要嗆人。

【情境二：股市相關圖表（K線、走勢、對帳單、損益）】：
👉 約 80~120 字，清楚說明你看到的重點，並用溫和建議口吻給偏多／偏保守方向與關鍵觀察價位。
👉 不要長篇大論，也不要命令口氣。`;

      const imagePart = {
        inlineData: {
          data: Buffer.from(imageBuffer).toString('base64'),
          mimeType: 'image/jpeg'
        }
      };

      let text = '';
      for (const modelName of candidateModels) {
        try {
          const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: { temperature: 0.7 }
          });
          const res = await model.generateContent([prompt, imagePart]);
          text = res.response.text().trim();
          if (text) break;
        } catch (modelErr) {
          logger.warn('LINEReply', `圖片分析模型 ${modelName} 呼叫異常: ` + modelErr.message);
        }
      }

      if (text) return text;
    } catch (err) {
      logger.warn('LINEReply', 'Gemini 圖片分析異常: ' + err.message);
    }
  }

  return `哎呀這張圖讀取有點卡，兄弟你再傳一次我幫你看！`;
};

/**
 * 處理 Webhook 收到的訊息事件 (支援文字提問與圖片分析)
 */
export const handleLineWebhookEvent = async (event) => {
  if (event.type !== 'message') {
    return false;
  }

  const replyToken = event.replyToken;
  const isGroup = event.source?.type === 'group' || event.source?.type === 'room';
  const msgType = event.message?.type;
  const sessionId = event.source?.groupId || event.source?.roomId || event.source?.userId || 'default_session';
  const groupId = event.source?.groupId;
  const userId = event.source?.userId;

  // 1. 處理文字提問
  if (msgType === 'text') {
    const text = event.message.text.trim();

    if (isGroup) {
      const mentees = event.message.mention?.mentees || [];
      const isDirectlyTagged = mentees.some(m => m.isSelf === true);
      const taggedOthers = mentees.some(m => m.isSelf === false);

      // 如果使用者有 @ 標註群組其他朋友（例如 @小明），且沒有呼叫機器人，絕對不可插嘴！
      if (taggedOthers && !isDirectlyTagged && !text.includes('財神熊')) {
        return false;
      }

      // 只有在明確呼叫機器人時才回覆：
      const isMentioned = isDirectlyTagged 
        || text.includes('財神熊') 
        || /@\s*(財神熊|機器人|bot)/i.test(text)
        || text.startsWith('!')
        || text.startsWith('/');

      if (!isMentioned) {
        return false; // 在群組裡平常朋友聊天完全不打擾
      }
    }

    let senderName = '群組朋友';
    if (userId) {
      try {
        senderName = await getUserDisplayName(groupId, userId);
      } catch (e) {
        // 忽略
      }
    }
    if (/和順|星森/i.test(senderName)) {
      senderName = '和順老闆';
    }

    // 紀錄該群組最近一次 @財神熊 的時間與文字 (供先 @ 後傳圖片使用)
    recentGroupMentions.set(sessionId, { timestamp: Date.now(), text });

    // 檢查群組過去 60 秒內是否剛好有上傳過圖片，且文字意圖包含看圖？
    // (例如使用者先傳了一張照片，緊接著 @財神熊 看這張 / 幫看這張 / @財神熊)
    const cleanForImage = text.replace(/@\s*[\w\u4e00-\u9fa5]+/g, '').trim();
    const cachedImage = recentGroupImages.get(sessionId);
    const hasRecentImage = cachedImage && (Date.now() - cachedImage.timestamp < 60000);
    const isImageIntent = /圖|照|截圖|看這|幫看|看下|分析這|這張|這檔|這支/i.test(cleanForImage) || cleanForImage === '' || cleanForImage === '看';

    if (hasRecentImage && isImageIntent) {
      // 成功匹配：使用者傳了圖並 @財神熊 看圖！
      recentGroupImages.delete(sessionId);
      recentGroupMentions.delete(sessionId);

      logger.info('LINEReply', `收到 [${senderName}] @財神熊 看圖: "${text}"`);
      const replyContent = await processUserImage(cachedImage.imageBuffer, text);
      const ok = await replyLineMessage(replyToken, applyHonorific(replyContent, senderName));
      logger.info('LINEReply', `看圖回覆結果: ${ok ? '成功' : '失敗'}`);
      return ok;
    }

    // 正常的純文字提問流程
    logger.info('LINEReply', `收到 [${senderName}] 提問: "${text}" (replyToken: ${replyToken})`);
    const replyContent = await processUserQuestion(text, sessionId, senderName);
    const ok = await replyLineMessage(replyToken, replyContent);
    logger.info('LINEReply', `回覆結果: ${ok ? '成功' : '失敗'}`);
    return ok;
  }

  // 2. 處理圖片訊息
  if (msgType === 'image') {
    try {
      const imageBuffer = await downloadLineImage(event.message.id);
      if (!imageBuffer) return false;

      // 快取該群組圖片（保存 3 分鐘，等待使用者 @財神熊 指示看圖）
      recentGroupImages.set(sessionId, { imageBuffer, timestamp: Date.now() });

      // 檢查使用者是否在 60 秒前才剛 @財神熊（例如先打字「@財神熊 幫看這張」，接著立刻丟出圖片）
      const lastMention = recentGroupMentions.get(sessionId);
      const isMentionPending = lastMention && (Date.now() - lastMention.timestamp < 60000);

      // 如果是在 1 對 1 私聊，或是群組裡使用者剛剛才 @過財神熊：
      if (!isGroup || isMentionPending) {
        const userPrompt = isMentionPending ? lastMention.text : '';
        recentGroupImages.delete(sessionId);
        recentGroupMentions.delete(sessionId);

        logger.info('LINEReply', `📸 收到圖片且匹配到 @財神熊，開始進行 AI 分析與回覆...`);
        const replyContent = await processUserImage(imageBuffer, userPrompt);
        const ok = await replyLineMessage(replyToken, applyHonorific(replyContent, senderName));
        logger.info('LINEReply', `圖片回覆結果: ${ok ? '成功' : '失敗'}`);
        return ok;
      }

      // 如果在群組內，且【沒有 @財神熊】：
      // 絕對不主動插話！只默默暫存圖片，靜候使用者 @財神熊 才是請它看！
      logger.info('LINEReply', '📸 群組收到日常圖片，未 @財神熊，保持靜音並快取等待 @ 指示。');
      return false;
    } catch (err) {
      logger.error('LINEReply', '處理圖片失敗: ' + err.message);
      return false;
    }
  }

  return false;
};
