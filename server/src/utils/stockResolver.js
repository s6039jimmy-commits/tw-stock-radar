import axios from 'axios';
import { logger } from './logger.js';

let stockNameMap = new Map(); // name -> code
let stockCodeMap = new Map(); // code -> name
let lastUpdate = 0;
const CACHE_TTL = 12 * 60 * 60 * 1000; // 12 hours

// 常用基本對應
const COMMON_MAP = {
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
  '00929': '00929',
  '沛爾生醫': '6949',
  '沛爾': '6949'
};

export const initStockList = async () => {
  if (Date.now() - lastUpdate < CACHE_TTL && stockNameMap.size > 0) {
    return;
  }

  // 先載入常用
  for (const [name, code] of Object.entries(COMMON_MAP)) {
    stockNameMap.set(name, code);
    stockCodeMap.set(code, name);
  }

  try {
    const res = await axios.get('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL', { timeout: 10000 });
    const list = res.data || [];
    for (const item of list) {
      const code = item.Code?.trim();
      const rawName = item.Name?.trim() || '';
      if (!code || !rawName) continue;

      // 清理名稱中的符號，例如 沛爾生醫*-創 -> 沛爾生醫
      const cleanName = rawName.replace(/[\*創新櫃]+/g, '').trim();

      stockNameMap.set(rawName, code);
      if (cleanName && cleanName !== rawName) {
        stockNameMap.set(cleanName, code);
      }
      stockCodeMap.set(code, cleanName || rawName);
    }
    lastUpdate = Date.now();
    logger.info('StockResolver', `全台股清單更新成功，已載入 ${stockNameMap.size} 個股票標稱`);
  } catch (e) {
    logger.warn('StockResolver', '更新台股清單失敗，使用內建常用標的清單: ' + e.message);
  }
};

const pad2 = (n) => String(n).padStart(2, '0');

const getTaiwanDateParts = (offsetDays = 0) => {
  const tw = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Taipei' }));
  tw.setDate(tw.getDate() + offsetDays);
  return {
    yyyy: String(tw.getFullYear()),
    mmdd: `${pad2(tw.getMonth() + 1)}${pad2(tw.getDate())}`,
    yyyymmdd: `${tw.getFullYear()}${pad2(tw.getMonth() + 1)}${pad2(tw.getDate())}`
  };
};

const isValidMonthDay = (code) => {
  if (!/^\d{4}$/.test(code)) return false;
  const mm = parseInt(code.slice(0, 2), 10);
  const dd = parseInt(code.slice(2, 4), 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return false;
  // 粗略擋非法日（2/30、4/31）
  const daysInMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return dd <= daysInMonth[mm - 1];
};

/**
 * 判斷 4 碼數字是否更像「日期 / 點位 / 年份」，而不是個股代號
 * 例：今天 12/01 說「1201多頭回歸」→ 應視為日期，不是味全 (1201)
 */
export const isLikelyNonStockNumber = (code, queryText = '') => {
  const clean = String(queryText || '');

  // 明確個股語境：允許把同形數字當代號（「1201怎麼看」「味全1201」）
  const hasExplicitStockIntent = /(股價|報價|這[檔支隻]|那[檔支隻]|停損|停利|加碼|減碼|進場|出場|買進|賣出|持股|K線|均線|支撐|壓力|怎麼看|能不能[買追賣]|要不要[買追賣]|技術面|基本面|籌碼)/i.test(clean)
    || Array.from(stockNameMap.keys()).some((name) => name.length >= 2 && clean.includes(name));

  if (hasExplicitStockIntent) return false;

  // 年份（2024~2099）
  if (/^20[2-9]\d$/.test(code)) return true;

  // 4 碼合法 MMDD：沒有明確個股語境時，一律先當日期（1201 = 12/01，不是味全）
  if (isValidMonthDay(code)) {
    return true;
  }

  // 常見指數／點位口語，且沒有個股意圖時不硬當代號
  if (/^(1[0-9]{3}|2[0-9]{3}|3[0-5]\d{2})$/.test(code) && /(點|關卡|大盤|加權|守|破|站上|失守)/.test(clean)) {
    return true;
  }

  return false;
};

/**
 * 從使用者文字中自動解析出股票代碼與名稱
 */
export const resolveStock = async (queryText) => {
  if (stockNameMap.size === 0) {
    await initStockList();
  }

  const clean = queryText.replace(/@\S+/g, '').trim();

  // 1. 純數字代碼匹配：必須真正存在於台股官方清單中 (例如 2330, 6949, 0056)，嚴防把日期(1201/1124)、點位(2000)、年份(2026)等誤判為個股代號！
  const matches = clean.match(/\d{4,6}/g);
  if (matches) {
    for (const code of matches) {
      if (!stockCodeMap.has(code)) continue;
      if (isLikelyNonStockNumber(code, clean)) {
        logger.info('StockResolver', `略過疑似非代號數字 ${code}（日期/點位/年份），原文：「${clean}」`);
        continue;
      }
      return { symbol: code, name: stockCodeMap.get(code) };
    }
  }

  // 2. 名稱完全或部分匹配 (由長到短優先匹配，避免誤判)
  const sortedNames = Array.from(stockNameMap.keys()).sort((a, b) => b.length - a.length);
  for (const name of sortedNames) {
    if (name.length >= 2 && clean.includes(name)) {
      const code = stockNameMap.get(name);
      return { symbol: code, name };
    }
  }

  return null;
};

/**
 * 從提問文字抓出「MMDD 日期」語意，供對話 prompt 明確告知模型：這是日期不是股號
 * 例：「1201多頭回歸」→ { raw: '1201', label: '12/01' }
 */
export const extractDateHint = (queryText) => {
  const clean = String(queryText || '').replace(/@\S+/g, '').trim();
  const matches = clean.match(/\d{4}/g) || [];
  for (const code of matches) {
    if (!isValidMonthDay(code)) continue;
    // 若同時有明確個股意圖（如「1201怎麼看」），就不當日期提示
    if (!isLikelyNonStockNumber(code, clean)) continue;
    return {
      raw: code,
      label: `${code.slice(0, 2)}/${code.slice(2, 4)}`,
      isToday: code === getTaiwanDateParts(0).mmdd
    };
  }
  return null;
};
