import { getMarketQuotesCache, setMarketQuotesCache } from "./db.ts";

export type MarketCategory = "tgju" | "forex" | "stocks" | "crypto_usdt" | "nobitex_irr";

export interface MarketAsset {
  id: string;           // Canonical ID stored in bot_users.price_symbols
  symbol: string;       // Short display ticker
  nameFa: string;
  emoji: string;
  category: MarketCategory;
  source: "tgju" | "tradingview" | "nobitex";
  decimals: number;
  unit: string;         // "$" | "" | "ریال"
}

export const CATEGORY_META: Record<MarketCategory, { titleFa: string; emoji: string; sourceLabel: string }> = {
  tgju: { titleFa: "طلا، سکه، ارز آزاد و نفت", emoji: "🥇", sourceLabel: "بازار داخلی" },
  forex: { titleFa: "فارکس، انس جهانی و کامودیتی", emoji: "💱", sourceLabel: "TradingView" },
  stocks: { titleFa: "سهام و شاخص‌های آمریکا", emoji: "📈", sourceLabel: "TradingView" },
  crypto_usdt: { titleFa: "رمزارزها به تتر (USDT)", emoji: "🪙", sourceLabel: "TradingView" },
  nobitex_irr: { titleFa: "رمزارزها به ریال (تومانی)", emoji: "🇮🇷", sourceLabel: "بازار تومانی" },
};

export const MARKET_CATALOG: MarketAsset[] = [
  // Gold, Coins, Iran FX & Oil (TGJU)
  { id: "TG:geram18", symbol: "GOLD18", nameFa: "طلای ۱۸ عیار (گرم)", emoji: "🥇", category: "tgju", source: "tgju", decimals: 0, unit: "ریال" },
  { id: "TG:geram24", symbol: "GOLD24", nameFa: "طلای ۲۴ عیار (گرم)", emoji: "🏅", category: "tgju", source: "tgju", decimals: 0, unit: "ریال" },
  { id: "TG:gold_melted_transfer", symbol: "ABSHODE", nameFa: "طلای آبشده نقدی", emoji: "🔶", category: "tgju", source: "tgju", decimals: 0, unit: "ریال" },
  { id: "TG:mesghal", symbol: "MESGHAL", nameFa: "مثقال طلا", emoji: "⚖️", category: "tgju", source: "tgju", decimals: 0, unit: "ریال" },
  { id: "TG:sekee", symbol: "EMAMI", nameFa: "سکه امامی", emoji: "🪙", category: "tgju", source: "tgju", decimals: 0, unit: "ریال" },
  { id: "TG:sekeb", symbol: "BAHAR", nameFa: "سکه بهار آزادی", emoji: "🪙", category: "tgju", source: "tgju", decimals: 0, unit: "ریال" },
  { id: "TG:nim", symbol: "NIM", nameFa: "نیم‌سکه", emoji: "🌗", category: "tgju", source: "tgju", decimals: 0, unit: "ریال" },
  { id: "TG:rob", symbol: "ROB", nameFa: "ربع‌سکه", emoji: "🌒", category: "tgju", source: "tgju", decimals: 0, unit: "ریال" },
  { id: "TG:gerami", symbol: "GERAMI", nameFa: "سکه گرمی", emoji: "🔸", category: "tgju", source: "tgju", decimals: 0, unit: "ریال" },
  { id: "TG:price_dollar_rl", symbol: "USD/IRR", nameFa: "دلار آزاد", emoji: "💵", category: "tgju", source: "tgju", decimals: 0, unit: "ریال" },
  { id: "TG:price_eur", symbol: "EUR/IRR", nameFa: "یورو آزاد", emoji: "💶", category: "tgju", source: "tgju", decimals: 0, unit: "ریال" },
  { id: "TG:price_aed", symbol: "AED/IRR", nameFa: "درهم امارات", emoji: "🇦🇪", category: "tgju", source: "tgju", decimals: 0, unit: "ریال" },
  { id: "TG:price_gbp", symbol: "GBP/IRR", nameFa: "پوند انگلیس", emoji: "💷", category: "tgju", source: "tgju", decimals: 0, unit: "ریال" },
  { id: "TG:oil_brent", symbol: "BRENT", nameFa: "نفت برنت", emoji: "🛢️", category: "tgju", source: "tgju", decimals: 2, unit: "$" },

  // Forex & Commodities (TradingView)
  { id: "OANDA:XAUUSD", symbol: "XAUUSD", nameFa: "انس جهانی طلا", emoji: "🥇", category: "forex", source: "tradingview", decimals: 2, unit: "$" },
  { id: "TVC:DXY", symbol: "DXY", nameFa: "شاخص دلار آمریکا", emoji: "💵", category: "forex", source: "tradingview", decimals: 3, unit: "" },
  { id: "FX:EURUSD", symbol: "EURUSD", nameFa: "یورو / دلار", emoji: "🇪🇺", category: "forex", source: "tradingview", decimals: 5, unit: "" },
  { id: "FX:GBPUSD", symbol: "GBPUSD", nameFa: "پوند / دلار", emoji: "🇬🇧", category: "forex", source: "tradingview", decimals: 5, unit: "" },
  { id: "FX:USDJPY", symbol: "USDJPY", nameFa: "دلار / ین ژاپن", emoji: "🇯🇵", category: "forex", source: "tradingview", decimals: 3, unit: "" },
  { id: "FX:USDCHF", symbol: "USDCHF", nameFa: "دلار / فرانک", emoji: "🇨🇭", category: "forex", source: "tradingview", decimals: 5, unit: "" },
  { id: "FX:AUDUSD", symbol: "AUDUSD", nameFa: "دلار استرالیا / دلار", emoji: "🇦🇺", category: "forex", source: "tradingview", decimals: 5, unit: "" },
  { id: "FX:USDCAD", symbol: "USDCAD", nameFa: "دلار / دلار کانادا", emoji: "🇨🇦", category: "forex", source: "tradingview", decimals: 5, unit: "" },
  { id: "FX:NZDUSD", symbol: "NZDUSD", nameFa: "دلار نیوزیلند / دلار", emoji: "🇳🇿", category: "forex", source: "tradingview", decimals: 5, unit: "" },
  { id: "FX:EURGBP", symbol: "EURGBP", nameFa: "یورو / پوند", emoji: "🇪🇺", category: "forex", source: "tradingview", decimals: 5, unit: "" },
  { id: "FX:EURJPY", symbol: "EURJPY", nameFa: "یورو / ین ژاپن", emoji: "💴", category: "forex", source: "tradingview", decimals: 3, unit: "" },
  { id: "FX:GBPJPY", symbol: "GBPJPY", nameFa: "پوند / ین ژاپن", emoji: "💷", category: "forex", source: "tradingview", decimals: 3, unit: "" },
  { id: "FX:AUDJPY", symbol: "AUDJPY", nameFa: "دلار استرالیا / ین", emoji: "🦘", category: "forex", source: "tradingview", decimals: 3, unit: "" },
  { id: "FX:CADJPY", symbol: "CADJPY", nameFa: "دلار کانادا / ین", emoji: "🍁", category: "forex", source: "tradingview", decimals: 3, unit: "" },
  { id: "NYMEX:CL1!", symbol: "USOIL", nameFa: "نفت خام WTI", emoji: "🛢️", category: "forex", source: "tradingview", decimals: 2, unit: "$" },

  // Stocks & Indices (TradingView)
  { id: "SP:SPX", symbol: "SPX", nameFa: "شاخص S&P 500", emoji: "🇺🇸", category: "stocks", source: "tradingview", decimals: 2, unit: "" },
  { id: "NASDAQ:NDX", symbol: "NDX", nameFa: "شاخص نزدک ۱۰۰", emoji: "📊", category: "stocks", source: "tradingview", decimals: 2, unit: "" },
  { id: "DJ:DJI", symbol: "DJI", nameFa: "شاخص داوجونز", emoji: "🏛️", category: "stocks", source: "tradingview", decimals: 2, unit: "" },
  { id: "NASDAQ:AAPL", symbol: "AAPL", nameFa: "سهام اپل", emoji: "🍎", category: "stocks", source: "tradingview", decimals: 2, unit: "$" },
  { id: "NASDAQ:TSLA", symbol: "TSLA", nameFa: "سهام تسلا", emoji: "🚗", category: "stocks", source: "tradingview", decimals: 2, unit: "$" },
  { id: "NASDAQ:NVDA", symbol: "NVDA", nameFa: "سهام انویدیا", emoji: "🟢", category: "stocks", source: "tradingview", decimals: 2, unit: "$" },
  { id: "NASDAQ:MSFT", symbol: "MSFT", nameFa: "سهام مایکروسافت", emoji: "🪟", category: "stocks", source: "tradingview", decimals: 2, unit: "$" },
  { id: "NASDAQ:AMZN", symbol: "AMZN", nameFa: "سهام آمازون", emoji: "📦", category: "stocks", source: "tradingview", decimals: 2, unit: "$" },
  { id: "NASDAQ:GOOGL", symbol: "GOOGL", nameFa: "سهام گوگل", emoji: "🔎", category: "stocks", source: "tradingview", decimals: 2, unit: "$" },
  { id: "NASDAQ:META", symbol: "META", nameFa: "سهام متا", emoji: "♾️", category: "stocks", source: "tradingview", decimals: 2, unit: "$" },
  { id: "NASDAQ:NFLX", symbol: "NFLX", nameFa: "سهام نتفلیکس", emoji: "🎬", category: "stocks", source: "tradingview", decimals: 2, unit: "$" },
  { id: "NASDAQ:AMD", symbol: "AMD", nameFa: "سهام AMD", emoji: "💻", category: "stocks", source: "tradingview", decimals: 2, unit: "$" },
  { id: "NASDAQ:COIN", symbol: "COIN", nameFa: "سهام کوین‌بیس", emoji: "🪙", category: "stocks", source: "tradingview", decimals: 2, unit: "$" },

  // Crypto to USDT (TradingView)
  { id: "BINANCE:BTCUSDT", symbol: "BTC", nameFa: "بیت‌کوین / تتر", emoji: "₿", category: "crypto_usdt", source: "tradingview", decimals: 2, unit: "$" },
  { id: "BINANCE:ETHUSDT", symbol: "ETH", nameFa: "اتریوم / تتر", emoji: "💎", category: "crypto_usdt", source: "tradingview", decimals: 2, unit: "$" },
  { id: "BINANCE:PAXGUSDT", symbol: "PAXG", nameFa: "پکس‌گلد / تتر", emoji: "🥇", category: "crypto_usdt", source: "tradingview", decimals: 2, unit: "$" },
  { id: "BINANCE:SOLUSDT", symbol: "SOL", nameFa: "سولانا / تتر", emoji: "⚡", category: "crypto_usdt", source: "tradingview", decimals: 2, unit: "$" },
  { id: "BINANCE:BNBUSDT", symbol: "BNB", nameFa: "بایننس‌کوین / تتر", emoji: "🟡", category: "crypto_usdt", source: "tradingview", decimals: 2, unit: "$" },
  { id: "BINANCE:XRPUSDT", symbol: "XRP", nameFa: "ریپل / تتر", emoji: "💧", category: "crypto_usdt", source: "tradingview", decimals: 4, unit: "$" },
  { id: "BINANCE:TRXUSDT", symbol: "TRX", nameFa: "ترون / تتر", emoji: "🔴", category: "crypto_usdt", source: "tradingview", decimals: 4, unit: "$" },
  { id: "BINANCE:DOGEUSDT", symbol: "DOGE", nameFa: "دوج‌کوین / تتر", emoji: "🐶", category: "crypto_usdt", source: "tradingview", decimals: 5, unit: "$" },
  { id: "BINANCE:ADAUSDT", symbol: "ADA", nameFa: "کاردانو / تتر", emoji: "🔵", category: "crypto_usdt", source: "tradingview", decimals: 4, unit: "$" },
  { id: "BINANCE:NOTUSDT", symbol: "NOT", nameFa: "نات‌کوین / تتر", emoji: "🪙", category: "crypto_usdt", source: "tradingview", decimals: 6, unit: "$" },
  { id: "BINANCE:DOGSUSDT", symbol: "DOGS", nameFa: "داگز / تتر", emoji: "🐾", category: "crypto_usdt", source: "tradingview", decimals: 6, unit: "$" },
  { id: "BINANCE:SUSDT", symbol: "S", nameFa: "سونیک / تتر", emoji: "🌀", category: "crypto_usdt", source: "tradingview", decimals: 4, unit: "$" },

  // Crypto to IRR (Toman Market)
  { id: "NB:usdt-rls", symbol: "USDT/IRR", nameFa: "تتر (تومانی)", emoji: "💵", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
  { id: "NB:btc-rls", symbol: "BTC/IRR", nameFa: "بیت‌کوین (تومانی)", emoji: "₿", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
  { id: "NB:eth-rls", symbol: "ETH/IRR", nameFa: "اتریوم (تومانی)", emoji: "💎", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
  { id: "NB:paxg-rls", symbol: "PAXG/IRR", nameFa: "پکس‌گلد (تومانی)", emoji: "🥇", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
  { id: "NB:sol-rls", symbol: "SOL/IRR", nameFa: "سولانا (تومانی)", emoji: "⚡", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
  { id: "NB:bnb-rls", symbol: "BNB/IRR", nameFa: "بایننس‌کوین (تومانی)", emoji: "🟡", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
  { id: "NB:trx-rls", symbol: "TRX/IRR", nameFa: "ترون (تومانی)", emoji: "🔴", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
  { id: "NB:xrp-rls", symbol: "XRP/IRR", nameFa: "ریپل (تومانی)", emoji: "💧", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
  { id: "NB:doge-rls", symbol: "DOGE/IRR", nameFa: "دوج‌کوین (تومانی)", emoji: "🐶", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
  { id: "NB:ada-rls", symbol: "ADA/IRR", nameFa: "کاردانو (تومانی)", emoji: "🔵", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
  { id: "NB:1k_shib-rls", symbol: "1KSHIB/IRR", nameFa: "شیبا ۱۰۰۰تایی (تومانی)", emoji: "🐕", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
  { id: "NB:s-rls", symbol: "S/IRR", nameFa: "سونیک (تومانی)", emoji: "🌀", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
  { id: "NB:gram-rls", symbol: "GRAM/IRR", nameFa: "گرام (تومانی)", emoji: "✈️", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
  { id: "NB:not-rls", symbol: "NOT/IRR", nameFa: "نات‌کوین (تومانی)", emoji: "🪙", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
  { id: "NB:dogs-rls", symbol: "DOGS/IRR", nameFa: "داگز (تومانی)", emoji: "🐾", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
  { id: "NB:x-rls", symbol: "X/IRR", nameFa: "ایکس‌امپایر (تومانی)", emoji: "❌", category: "nobitex_irr", source: "nobitex", decimals: 0, unit: "ریال" },
];

export const POPULAR_PRICE_SYMBOLS = [
  "TG:geram18",
  "TG:sekee",
  "TG:nim",
  "TG:rob",
  "TG:price_dollar_rl",
  "TG:price_eur",
  "TG:oil_brent",
  "OANDA:XAUUSD",
  "TVC:DXY",
  "FX:EURUSD",
  "NYMEX:CL1!",
  "NASDAQ:NDX",
  "BINANCE:BTCUSDT",
  "BINANCE:ETHUSDT",
  "NB:usdt-rls",
  "NB:btc-rls",
];

export const ASSET_BY_ID = new Map(MARKET_CATALOG.map((a) => [a.id, a]));

export interface MarketQuote {
  id: string;
  symbol: string;
  nameFa: string;
  emoji: string;
  category: MarketCategory;
  source: "tgju" | "tradingview" | "nobitex";
  price: number;
  changePct: number | null;
  high: number | null;
  low: number | null;
  decimals: number;
  unit: string;
}

interface RawQuote {
  price: number;
  changePct: number | null;
  high: number | null;
  low: number | null;
}

function parseFormattedNumber(raw: string | number | undefined | null): number {
  if (typeof raw === "number") return raw;
  if (!raw) return NaN;
  return Number(String(raw).replace(/,/g, "").trim());
}

async function fetchTgjuPrices(): Promise<Map<string, RawQuote>> {
  const out = new Map<string, RawQuote>();
  const endpoints = [
    "https://call1.tgju.org/ajax.json",
    "https://call2.tgju.org/ajax.json",
  ];
  let json: {
    current?: Record<string, {
      p?: string;
      dp?: string | number;
      dt?: string;
      h?: string;
      l?: string;
    }>;
  } | null = null;

  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          "Accept": "application/json",
        },
      });
      if (res.ok) {
        json = await res.json();
        break;
      }
    } catch {
      // Try backup TGJU endpoint
    }
  }

  if (!json?.current) return out;
  for (const [key, item] of Object.entries(json.current)) {
    const price = parseFormattedNumber(item.p);
    if (!Number.isFinite(price) || price <= 0) continue;
    const rawDp = parseFormattedNumber(item.dp);
    let changePct: number | null = null;
    if (Number.isFinite(rawDp)) {
      changePct = item.dt === "low" ? -Math.abs(rawDp) : Math.abs(rawDp);
    }
    const high = parseFormattedNumber(item.h);
    const low = parseFormattedNumber(item.l);
    out.set(`TG:${key}`, {
      price,
      changePct,
      high: Number.isFinite(high) ? high : null,
      low: Number.isFinite(low) ? low : null,
    });
  }
  return out;
}

async function fetchTradingViewTickers(tickers: string[]): Promise<Map<string, RawQuote>> {
  const out = new Map<string, RawQuote>();
  if (tickers.length === 0) return out;

  const res = await fetch("https://scanner.tradingview.com/global/scan", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Mozilla/5.0 (compatible; TradeCalendarBot/1.0)",
    },
    body: JSON.stringify({
      symbols: { tickers },
      columns: ["name", "close", "change", "high", "low"],
    }),
  });
  if (!res.ok) {
    throw new Error(`TradingView HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    data?: Array<{ s: string; d: Array<string | number | null> }>;
  };
  for (const row of data.data ?? []) {
    const close = Number(row.d?.[1]);
    if (!Number.isFinite(close)) continue;
    const chg = row.d?.[2] !== null && row.d?.[2] !== undefined ? Number(row.d[2]) : null;
    const high = row.d?.[3] !== null && row.d?.[3] !== undefined ? Number(row.d[3]) : null;
    const low = row.d?.[4] !== null && row.d?.[4] !== undefined ? Number(row.d[4]) : null;
    out.set(row.s, {
      price: close,
      changePct: chg !== null && Number.isFinite(chg) ? chg : null,
      high: high !== null && Number.isFinite(high) ? high : null,
      low: low !== null && Number.isFinite(low) ? low : null,
    });
  }
  return out;
}

async function fetchNobitexStats(): Promise<Map<string, RawQuote>> {
  const out = new Map<string, RawQuote>();
  const res = await fetch("https://apiv2.nobitex.ir/market/stats", {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; TradeCalendarBot/1.0)",
      "Accept": "application/json",
    },
  });
  if (!res.ok) {
    throw new Error(`Nobitex HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    stats?: Record<string, {
      latest?: string;
      dayChange?: string;
      dayHigh?: string;
      dayLow?: string;
    }>;
  };
  for (const [pairKey, st] of Object.entries(json.stats ?? {})) {
    const latest = Number(st.latest);
    if (!Number.isFinite(latest)) continue;
    const chg = st.dayChange !== undefined ? Number(st.dayChange) : null;
    const high = st.dayHigh !== undefined ? Number(st.dayHigh) : null;
    const low = st.dayLow !== undefined ? Number(st.dayLow) : null;
    out.set(`NB:${pairKey}`, {
      price: latest,
      changePct: chg !== null && Number.isFinite(chg) ? chg : null,
      high: high !== null && Number.isFinite(high) ? high : null,
      low: low !== null && Number.isFinite(low) ? low : null,
    });
  }
  return out;
}

export interface ChannelRawMaps {
  tgMap: Map<string, RawQuote>;
  tvMap: Map<string, RawQuote>;
  nbMap: Map<string, RawQuote>;
}

export async function fetchChannelRawMaps(tvTickers: string[]): Promise<ChannelRawMaps> {
  const [tgRes, tvRes, nbRes] = await Promise.allSettled([
    fetchTgjuPrices(),
    fetchTradingViewTickers(tvTickers),
    fetchNobitexStats(),
  ]);
  return {
    tgMap: tgRes.status === "fulfilled" ? tgRes.value : new Map<string, RawQuote>(),
    tvMap: tvRes.status === "fulfilled" ? tvRes.value : new Map<string, RawQuote>(),
    nbMap: nbRes.status === "fulfilled" ? nbRes.value : new Map<string, RawQuote>(),
  };
}

export async function fetchMarketQuotes(symbolIds?: string[]): Promise<MarketQuote[]> {
  const wantedAssets = symbolIds
    ? symbolIds.map((id) => ASSET_BY_ID.get(id)).filter((a): a is MarketAsset => Boolean(a))
    : MARKET_CATALOG;

  if (wantedAssets.length === 0) return [];

  const needTgju = wantedAssets.some((a) => a.source === "tgju");
  const tvTickers = wantedAssets.filter((a) => a.source === "tradingview").map((a) => a.id);
  const needNobitex = wantedAssets.some((a) => a.source === "nobitex");

  const [tgRes, tvRes, nbRes] = await Promise.allSettled([
    needTgju ? fetchTgjuPrices() : Promise.resolve(new Map<string, RawQuote>()),
    fetchTradingViewTickers(tvTickers),
    needNobitex ? fetchNobitexStats() : Promise.resolve(new Map<string, RawQuote>()),
  ]);

  const tgMap = tgRes.status === "fulfilled" ? tgRes.value : new Map<string, RawQuote>();
  const tvMap = tvRes.status === "fulfilled" ? tvRes.value : new Map<string, RawQuote>();
  const nbMap = nbRes.status === "fulfilled" ? nbRes.value : new Map<string, RawQuote>();

  const quotes: MarketQuote[] = [];
  for (const asset of wantedAssets) {
    const raw = asset.source === "tgju"
      ? tgMap.get(asset.id)
      : asset.source === "tradingview"
      ? tvMap.get(asset.id)
      : nbMap.get(asset.id);
    if (!raw) continue;
    quotes.push({
      id: asset.id,
      symbol: asset.symbol,
      nameFa: asset.nameFa,
      emoji: asset.emoji,
      category: asset.category,
      source: asset.source,
      price: raw.price,
      changePct: raw.changePct,
      high: raw.high,
      low: raw.low,
      decimals: asset.decimals,
      unit: asset.unit,
    });
  }
  return quotes;
}

export function formatQuotePrice(q: MarketQuote): string {
  if (q.unit === "ریال") {
    let toman = q.price / 10;
    if (toman >= 100_000_000) {
      toman = Math.round(toman / 100_000) * 100_000;
    } else {
      toman = Math.round(toman);
    }
    const rial = Math.round(toman * 10).toLocaleString("en-US");
    const tomanStr = toman.toLocaleString("en-US");
    return `${rial} ریال (${tomanStr} تومان)`;
  }
  const numStr = q.price.toLocaleString("en-US", {
    minimumFractionDigits: Math.min(q.decimals, 2),
    maximumFractionDigits: q.decimals,
  });
  return q.unit === "$" ? `$${numStr}` : numStr;
}

const QUOTES_CACHE_TTL_MS = 30_000;
let memQuotesCache: { quotes: MarketQuote[]; fetchedAtMs: number } | null = null;
let inFlightQuotesFetch: Promise<MarketQuote[]> | null = null;

/**
 * Shared 30-second multi-layer cache (per-isolate memory + Postgres JSONB row)
 * so concurrent App / Mini App / Bot requests never overload upstream APIs or the DB.
 */
export async function fetchMarketQuotesCached(symbolIds?: string[]): Promise<MarketQuote[]> {
  const nowMs = Date.now();
  let allQuotes: MarketQuote[] | null = null;

  if (memQuotesCache && nowMs - memQuotesCache.fetchedAtMs < QUOTES_CACHE_TTL_MS) {
    allQuotes = memQuotesCache.quotes;
  }

  if (!allQuotes) {
    try {
      const dbRow = await getMarketQuotesCache("all_quotes_v1");
      if (dbRow && Array.isArray(dbRow.payload) && dbRow.payload.length > 0) {
        const fetchedAtMs = Date.parse(dbRow.fetched_at);
        if (Number.isFinite(fetchedAtMs) && nowMs - fetchedAtMs < QUOTES_CACHE_TTL_MS) {
          allQuotes = dbRow.payload as MarketQuote[];
          memQuotesCache = { quotes: allQuotes, fetchedAtMs };
        }
      }
    } catch (err) {
      console.warn("getMarketQuotesCache read failed:", err);
    }
  }

  if (!allQuotes) {
    if (!inFlightQuotesFetch) {
      inFlightQuotesFetch = (async () => {
        const fresh = await fetchMarketQuotes();
        const ts = Date.now();
        if (fresh.length > 0) {
          memQuotesCache = { quotes: fresh, fetchedAtMs: ts };
          await setMarketQuotesCache("all_quotes_v1", fresh).catch((err) => {
            console.warn("setMarketQuotesCache write failed:", err);
          });
        }
        return fresh;
      })().finally(() => {
        inFlightQuotesFetch = null;
      });
    }
    allQuotes = await inFlightQuotesFetch;
  }

  if (!symbolIds) return allQuotes;
  const byId = new Map(allQuotes.map((q) => [q.id, q]));
  return symbolIds.map((id) => byId.get(id)).filter((q): q is MarketQuote => Boolean(q));
}

let memRawMapsCache: { maps: ChannelRawMaps; fetchedAtMs: number } | null = null;
let inFlightRawMapsFetch: Promise<ChannelRawMaps> | null = null;

export async function fetchChannelRawMapsCached(tvTickers: string[]): Promise<ChannelRawMaps> {
  const nowMs = Date.now();
  if (memRawMapsCache && nowMs - memRawMapsCache.fetchedAtMs < QUOTES_CACHE_TTL_MS) {
    return memRawMapsCache.maps;
  }

  try {
    const dbRow = await getMarketQuotesCache("inline_raw_v1");
    if (dbRow && dbRow.payload && typeof dbRow.payload === "object") {
      const fetchedAtMs = Date.parse(dbRow.fetched_at);
      if (Number.isFinite(fetchedAtMs) && nowMs - fetchedAtMs < QUOTES_CACHE_TTL_MS) {
        const p = dbRow.payload as {
          tg?: Array<[string, RawQuote]>;
          tv?: Array<[string, RawQuote]>;
          nb?: Array<[string, RawQuote]>;
        };
        const maps: ChannelRawMaps = {
          tgMap: new Map(p.tg ?? []),
          tvMap: new Map(p.tv ?? []),
          nbMap: new Map(p.nb ?? []),
        };
        memRawMapsCache = { maps, fetchedAtMs };
        return maps;
      }
    }
  } catch (err) {
    console.warn("getMarketQuotesCache(inline) failed:", err);
  }

  if (!inFlightRawMapsFetch) {
    inFlightRawMapsFetch = (async () => {
      const fresh = await fetchChannelRawMaps(tvTickers);
      memRawMapsCache = { maps: fresh, fetchedAtMs: Date.now() };
      await setMarketQuotesCache("inline_raw_v1", {
        tg: Array.from(fresh.tgMap.entries()),
        tv: Array.from(fresh.tvMap.entries()),
        nb: Array.from(fresh.nbMap.entries()),
      }).catch((err) => {
        console.warn("setMarketQuotesCache(inline) failed:", err);
      });
      return fresh;
    })().finally(() => {
      inFlightRawMapsFetch = null;
    });
  }
  return await inFlightRawMapsFetch;
}
