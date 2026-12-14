import { fetchChannelRawMapsCached, MARKET_CATALOG } from "./prices.ts";
import { answerInlineQuery, isChannelMember } from "./telegram.ts";
import { getLocalParts } from "./timezone.ts";
import { InlineButton } from "./types.ts";
import { isAdminChat } from "./ui.ts";

const INLINE_TZ = "Asia/Tehran";
const THUMB_BASE = "https://xbxsbsvvnmmvpavwdtov.supabase.co/storage/v1/object/public/inline-thumbs";

const INLINE_TV_TICKERS = Array.from(
  new Set([
    ...MARKET_CATALOG.filter((a) => a.source === "tradingview").map((a) => a.id),
    "BINANCE:SHIBUSDT",
  ]),
);

const INLINE_SINGLE_ROW_BUTTONS: InlineButton[][] = [
  [
    { text: "📢 کانال قیمت لحظه‌ای", url: "https://t.me/TimePrice7", style: "primary" },
    { text: "🤖 ورود به ربات", url: "https://t.me/Trade_CalenderBOT", style: "success" },
  ],
];

function toPersianDigits(input: string): string {
  const fa = "۰۱۲۳۴۵۶۷۸۹";
  return input.replace(/\d/g, (d) => fa[Number(d)]);
}

function heartAndPctEn(pct: number | null | undefined): { heart: string; pctText: string } {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return { heart: "🤍", pctText: "" };
  }
  const absStr = Math.abs(pct).toFixed(2);
  if (pct > 0) return { heart: "💚", pctText: ` <i>(\u200E↑${absStr}%)</i>` };
  if (pct < 0) return { heart: "❤️", pctText: ` <i>(\u200E↓${absStr}%)</i>` };
  return { heart: "🤍", pctText: ` <i>(0.00%)</i>` };
}

function heartAndPctFa(pct: number | null | undefined): { heart: string; pctText: string } {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return { heart: "🤍", pctText: "" };
  }
  const absFa = toPersianDigits(Math.abs(pct).toFixed(2));
  if (pct > 0) return { heart: "💚", pctText: ` <i>(\u200E↑${absFa}٪\u200F)</i>` };
  if (pct < 0) return { heart: "❤️", pctText: ` <i>(\u200E↓${absFa}٪\u200F)</i>` };
  return { heart: "🤍", pctText: ` <i>(${toPersianDigits("0.00")}٪)</i>` };
}

function fmtUsdEn(price: number): string {
  if (price >= 100) return `$${Math.round(price).toLocaleString("en-US")}`;
  if (price >= 1) return `$${price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (price >= 0.01) return `$${price.toFixed(3)}`;
  if (price >= 0.0001) return `$${price.toFixed(4)}`;
  return `$${price.toFixed(7).replace(/0+$/, "")}`;
}

function fmtNumDecimals(price: number, decimals: number): string {
  return price.toLocaleString("en-US", {
    minimumFractionDigits: Math.min(decimals, 2),
    maximumFractionDigits: decimals,
  });
}

function fmtDollarFa(price: number): string {
  const num = price >= 100
    ? Math.round(price).toLocaleString("en-US")
    : price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${toPersianDigits(num)} دلار`;
}

function fmtTomanFa(rialPrice: number): string {
  let toman = rialPrice / 10;
  if (toman >= 100_000_000) {
    toman = Math.round(toman / 100_000) * 100_000;
  }
  const num = toman >= 10 ? Math.round(toman).toLocaleString("en-US") : toman.toFixed(1);
  return `${toPersianDigits(num)} تومان`;
}

function fmtCompactToman(rialPrice: number): string {
  let t = rialPrice / 10;
  if (t >= 100_000_000) {
    t = Math.round(t / 100_000) * 100_000;
  }
  if (t >= 1_000_000_000) return `${(t / 1_000_000_000).toFixed(2)}B ت`;
  if (t >= 1_000_000) return `${(t / 1_000_000).toFixed(1)}M ت`;
  return `${Math.round(t).toLocaleString("en-US")} ت`;
}

function formatStampFa(date: Date): string {
  const p = getLocalParts(date, INLINE_TZ);
  const jalali = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    timeZone: INLINE_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  return `\u200F⏱ ${jalali} – ${toPersianDigits(p.timeStr)}`;
}

function makeArticleResult(
  id: string,
  title: string,
  description: string,
  htmlText: string,
  thumbFile: string,
): Record<string, unknown> {
  return {
    type: "article",
    id,
    title,
    description,
    thumbnail_url: `${THUMB_BASE}/${thumbFile}`,
    thumbnail_width: 256,
    thumbnail_height: 256,
    input_message_content: {
      message_text: htmlText,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    },
    reply_markup: {
      inline_keyboard: INLINE_SINGLE_ROW_BUTTONS,
    },
  };
}

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function handleInlineQuery(iq: {
  id: string;
  from?: { id: number };
  query?: string;
}): Promise<void> {
  const userId = iq.from?.id ?? 0;
  if (userId > 0 && !isAdminChat(userId)) {
    const member = await isChannelMember(userId, "@TimePrice7");
    if (!member) {
      await answerInlineQuery(iq.id, [], 1, {
        isPersonal: true,
        button: {
          text: "🔒 برای استفاده ابتدا عضو کانال @TimePrice7 شوید",
          start_parameter: "join_required",
        },
      });
      return;
    }
  }

  const q = (iq.query ?? "").trim().toLowerCase();
  const now = new Date();
  const stamp = formatStampFa(now);

  const emptyRaw = { tgMap: new Map(), tvMap: new Map(), nbMap: new Map() };
  const rawMaps = await withTimeout(
    fetchChannelRawMapsCached(INLINE_TV_TICKERS).catch(() => emptyRaw),
    4500,
    emptyRaw,
  );

  const getRaw = (id: string) => {
    if (id.startsWith("TG:")) return rawMaps.tgMap.get(id);
    if (id.startsWith("NB:")) return rawMaps.nbMap.get(id);
    return rawMaps.tvMap.get(id);
  };

  // 1) 𝗧𝗼𝗺𝗮𝗻 𝗖𝗿𝘆𝗽𝘁𝗼 — دیجیتال به تومان
  const buildTomanDigitalCard = () => {
    const coins: Array<[string, string]> = [
      ["تتر", "NB:usdt-rls"],
      ["بیت‌کوین", "NB:btc-rls"],
      ["اتریوم", "NB:eth-rls"],
      ["پکس‌گلد", "NB:paxg-rls"],
      ["سولانا", "NB:sol-rls"],
      ["بایننس‌کوین", "NB:bnb-rls"],
      ["ترون", "NB:trx-rls"],
      ["ریپل", "NB:xrp-rls"],
      ["دوج‌کوین", "NB:doge-rls"],
      ["کاردانو", "NB:ada-rls"],
      ["شیبا", "NB:1k_shib-rls"],
      ["سونیک", "NB:s-rls"],
      ["گرام", "NB:gram-rls"],
      ["نات‌کوین", "NB:not-rls"],
      ["داگز", "NB:dogs-rls"],
      ["ایکس‌امپایر", "NB:x-rls"],
    ];
    const lines: string[] = [`\u200F🇮🇷 <b>𝗧𝗼𝗺𝗮𝗻 𝗖𝗿𝘆𝗽𝘁𝗼  •  دیجیتال به تومان</b>`, ``];
    for (const [name, id] of coins) {
      const raw = getRaw(id);
      if (!raw) continue;
      const { heart, pctText } = heartAndPctFa(raw.changePct);
      lines.push(`\u200F${heart} ${name}: <b>${fmtTomanFa(raw.price)}</b>${pctText}`);
    }
    lines.push(``, stamp, `\u200F<b>🔗 قیمت لحظه‌ای | طلا، ارز :</b> @TimePrice7`);
    const usdt = getRaw("NB:usdt-rls");
    const btc = getRaw("NB:btc-rls");
    const eth = getRaw("NB:eth-rls");
    const line1 = [
      usdt ? `💎 USDT: ${fmtCompactToman(usdt.price)}` : "",
      btc ? `₿ BTC: ${fmtCompactToman(btc.price)}` : "",
      eth ? `🔷 ETH: ${fmtCompactToman(eth.price)}` : "",
    ].filter(Boolean).join("  |  ");
    const desc = `${line1 || "نرخ لحظه‌ای رمزارزها به تومان"}\n✨ لیست کامل ۱۶ رمزارز برتر به تومان`;
    return makeArticleResult("pack_toman_digital", "🇮🇷 𝗧𝗼𝗺𝗮𝗻 𝗖𝗿𝘆𝗽𝘁𝗼 • دیجیتال به تومان", desc, lines.join("\n"), "toman_crypto.jpg");
  };

  // 2) 𝗨𝗦𝗗𝗧 𝗖𝗿𝘆𝗽𝘁𝗼 — دیجیتال به تتر
  const buildUsdtDigitalCard = () => {
    const coins: Array<{ name: string; id: string; mult?: number }> = [
      { name: "BTC", id: "BINANCE:BTCUSDT" },
      { name: "ETH", id: "BINANCE:ETHUSDT" },
      { name: "PAXG", id: "BINANCE:PAXGUSDT" },
      { name: "SOL", id: "BINANCE:SOLUSDT" },
      { name: "BNB", id: "BINANCE:BNBUSDT" },
      { name: "XRP", id: "BINANCE:XRPUSDT" },
      { name: "TRX", id: "BINANCE:TRXUSDT" },
      { name: "DOGE", id: "BINANCE:DOGEUSDT" },
      { name: "ADA", id: "BINANCE:ADAUSDT" },
      { name: "SHIB (1K)", id: "BINANCE:SHIBUSDT", mult: 1000 },
      { name: "S", id: "BINANCE:SUSDT" },
      { name: "GRAM", id: "NB:gram-usdt" },
      { name: "NOT", id: "BINANCE:NOTUSDT" },
      { name: "DOGS", id: "BINANCE:DOGSUSDT" },
    ];
    const lines: string[] = [`\u200F🪙 <b>𝗨𝗦𝗗𝗧 𝗖𝗿𝘆𝗽𝘁𝗼  •  دیجیتال به تتر</b>`, ``];
    for (const c of coins) {
      const raw = getRaw(c.id);
      if (!raw) continue;
      const { heart, pctText } = heartAndPctEn(raw.changePct);
      lines.push(`${heart} ${c.name}: <b>${fmtUsdEn(raw.price * (c.mult ?? 1))}</b>${pctText}`);
    }
    lines.push(``, stamp, `\u200F<b>🔗 قیمت لحظه‌ای | طلا، ارز :</b> @TimePrice7`);
    const btc = getRaw("BINANCE:BTCUSDT");
    const eth = getRaw("BINANCE:ETHUSDT");
    const sol = getRaw("BINANCE:SOLUSDT");
    const line1 = [
      btc ? `₿ BTC: ${fmtUsdEn(btc.price)}` : "",
      eth ? `💎 ETH: ${fmtUsdEn(eth.price)}` : "",
      sol ? `⚡ SOL: ${fmtUsdEn(sol.price)}` : "",
    ].filter(Boolean).join("  |  ");
    const desc = `${line1 || "نرخ دلاری رمزارزهای بین‌المللی"}\n🌐 لیست کامل ۱۴ رمزارز برتر به تتر`;
    return makeArticleResult("pack_usdt_digital", "🪙 𝗨𝗦𝗗𝗧 𝗖𝗿𝘆𝗽𝘁𝗼 • دیجیتال به تتر", desc, lines.join("\n"), "usdt_crypto.jpg");
  };

  // 3) 𝗚𝗼𝗹𝗱 & 𝗨𝗦𝗗 — طلا و دلار به تومان
  const buildGoldUsdCard = () => {
    const items: Array<{ name: string; id: string; isUsd?: boolean }> = [
      { name: "دلار آزاد", id: "TG:price_dollar_rl" },
      { name: "یورو آزاد", id: "TG:price_eur" },
      { name: "درهم امارات", id: "TG:price_aed" },
      { name: "پوند انگلیس", id: "TG:price_gbp" },
      { name: "طلای ۱۸ عیار", id: "TG:geram18" },
      { name: "طلای ۲۴ عیار", id: "TG:geram24" },
      { name: "طلای آبشده نقدی", id: "TG:gold_melted_transfer" },
      { name: "مثقال طلا", id: "TG:mesghal" },
      { name: "سکه امامی", id: "TG:sekee" },
      { name: "سکه بهار آزادی", id: "TG:sekeb" },
      { name: "نیم‌سکه", id: "TG:nim" },
      { name: "ربع‌سکه", id: "TG:rob" },
      { name: "سکه گرمی", id: "TG:gerami" },
      { name: "انس جهانی طلا", id: "OANDA:XAUUSD", isUsd: true },
      { name: "نفت برنت", id: "TG:oil_brent", isUsd: true },
    ];
    const lines: string[] = [`\u200F🥇 <b>𝗚𝗼𝗹𝗱 &amp; 𝗨𝗦𝗗  •  طلا و دلار به تومان</b>`, ``];
    for (const it of items) {
      const raw = getRaw(it.id);
      if (!raw) continue;
      const { heart, pctText } = heartAndPctFa(raw.changePct);
      const val = it.isUsd ? fmtDollarFa(raw.price) : fmtTomanFa(raw.price);
      lines.push(`\u200F${heart} ${it.name}: <b>${val}</b>${pctText}`);
    }
    lines.push(``, stamp, `\u200F<b>🔗 قیمت لحظه‌ای | طلا، ارز :</b> @TimePrice7`);
    const usd = getRaw("TG:price_dollar_rl");
    const g18 = getRaw("TG:geram18");
    const emami = getRaw("TG:sekee");
    const line1 = [
      usd ? `💵 دلار: ${fmtCompactToman(usd.price)}` : "",
      g18 ? `🥇 طلا۱۸: ${fmtCompactToman(g18.price)}` : "",
      emami ? `🪙 سکه: ${fmtCompactToman(emami.price)}` : "",
    ].filter(Boolean).join("  |  ");
    const desc = `${line1 || "نرخ طلا، سکه و ارز آزاد"}\n🏆 طلا ۱۸/۲۴، آبشده، مثقال، انواع سکه، دلار و انس`;
    return makeArticleResult("pack_gold_usd", "🥇 𝗚𝗼𝗹𝗱 & 𝗨𝗦𝗗 • طلا و دلار به تومان", desc, lines.join("\n"), "gold_usd.jpg");
  };

  // 4) 𝗙𝗼𝗿𝗲𝘅 𝗠𝗮𝗷𝗼𝗿𝘀 — تمام جفت‌ارزهای فارکس و کامودیتی
  const buildForexCard = () => {
    const pairs: Array<{ label: string; id: string; decimals: number; unit?: string }> = [
      { label: "XAU/USD (انس طلا)", id: "OANDA:XAUUSD", decimals: 2, unit: "$" },
      { label: "DXY (شاخص دلار)", id: "TVC:DXY", decimals: 3 },
      { label: "EUR/USD", id: "FX:EURUSD", decimals: 5 },
      { label: "GBP/USD", id: "FX:GBPUSD", decimals: 5 },
      { label: "USD/JPY", id: "FX:USDJPY", decimals: 3 },
      { label: "USD/CHF", id: "FX:USDCHF", decimals: 5 },
      { label: "AUD/USD", id: "FX:AUDUSD", decimals: 5 },
      { label: "USD/CAD", id: "FX:USDCAD", decimals: 5 },
      { label: "NZD/USD", id: "FX:NZDUSD", decimals: 5 },
      { label: "EUR/GBP", id: "FX:EURGBP", decimals: 5 },
      { label: "EUR/JPY", id: "FX:EURJPY", decimals: 3 },
      { label: "GBP/JPY", id: "FX:GBPJPY", decimals: 3 },
      { label: "AUD/JPY", id: "FX:AUDJPY", decimals: 3 },
      { label: "CAD/JPY", id: "FX:CADJPY", decimals: 3 },
      { label: "USOIL (نفت WTI)", id: "NYMEX:CL1!", decimals: 2, unit: "$" },
    ];
    const lines: string[] = [`\u200F💱 <b>𝗙𝗼𝗿𝗲𝘅 𝗠𝗮𝗿𝗸𝗲𝘁  •  بازار فارکس</b>`, ``];
    for (const p of pairs) {
      const raw = getRaw(p.id);
      if (!raw) continue;
      const { heart, pctText } = heartAndPctEn(raw.changePct);
      const val = p.unit === "$" ? fmtUsdEn(raw.price) : fmtNumDecimals(raw.price, p.decimals);
      lines.push(`${heart} ${p.label}: <b>${val}</b>${pctText}`);
    }
    lines.push(``, stamp, `\u200F<b>🔗 قیمت لحظه‌ای | طلا، ارز :</b> @TimePrice7`);
    const xau = getRaw("OANDA:XAUUSD");
    const eur = getRaw("FX:EURUSD");
    const dxy = getRaw("TVC:DXY");
    const line1 = [
      xau ? `🥇 XAU: ${fmtUsdEn(xau.price)}` : "",
      eur ? `🇪🇺 EUR: ${fmtNumDecimals(eur.price, 4)}` : "",
      dxy ? `💵 DXY: ${fmtNumDecimals(dxy.price, 2)}` : "",
    ].filter(Boolean).join("  |  ");
    const desc = `${line1 || "جفت‌ارزهای اصلی و کراس فارکس"}\n🌍 ۱۵ نماد کامل فارکس، انس جهانی، DXY و نفت`;
    return makeArticleResult("pack_forex", "💱 𝗙𝗼𝗿𝗲𝘅 𝗠𝗮𝗿𝗸𝗲𝘁 • بازار فارکس", desc, lines.join("\n"), "forex_market.jpg");
  };

  // 5) 𝗨𝗦 𝗦𝘁𝗼𝗰𝗸𝘀 — سهام و شاخص‌های آمریکا
  const buildStocksCard = () => {
    const stocks: Array<{ label: string; id: string; decimals: number; unit?: string }> = [
      { label: "S&P 500 (SPX)", id: "SP:SPX", decimals: 2 },
      { label: "Nasdaq 100 (NDX)", id: "NASDAQ:NDX", decimals: 2 },
      { label: "Dow Jones (DJI)", id: "DJ:DJI", decimals: 2 },
      { label: "🍎 Apple (AAPL)", id: "NASDAQ:AAPL", decimals: 2, unit: "$" },
      { label: "🚗 Tesla (TSLA)", id: "NASDAQ:TSLA", decimals: 2, unit: "$" },
      { label: "🟢 Nvidia (NVDA)", id: "NASDAQ:NVDA", decimals: 2, unit: "$" },
      { label: "🪟 Microsoft (MSFT)", id: "NASDAQ:MSFT", decimals: 2, unit: "$" },
      { label: "📦 Amazon (AMZN)", id: "NASDAQ:AMZN", decimals: 2, unit: "$" },
      { label: "🔎 Google (GOOGL)", id: "NASDAQ:GOOGL", decimals: 2, unit: "$" },
      { label: "♾️ Meta (META)", id: "NASDAQ:META", decimals: 2, unit: "$" },
      { label: "🎬 Netflix (NFLX)", id: "NASDAQ:NFLX", decimals: 2, unit: "$" },
      { label: "💻 AMD", id: "NASDAQ:AMD", decimals: 2, unit: "$" },
      { label: "🪙 Coinbase (COIN)", id: "NASDAQ:COIN", decimals: 2, unit: "$" },
    ];
    const lines: string[] = [`\u200F📈 <b>𝗨𝗦 𝗦𝘁𝗼𝗰𝗸𝘀  •  سهام و شاخص‌های آمریکا</b>`, ``];
    for (const s of stocks) {
      const raw = getRaw(s.id);
      if (!raw) continue;
      const { heart, pctText } = heartAndPctEn(raw.changePct);
      const val = s.unit === "$" ? `$${fmtNumDecimals(raw.price, s.decimals)}` : fmtNumDecimals(raw.price, s.decimals);
      lines.push(`${heart} ${s.label}: <b>${val}</b>${pctText}`);
    }
    lines.push(``, stamp, `\u200F<b>🔗 قیمت لحظه‌ای | طلا، ارز :</b> @TimePrice7`);
    const spx = getRaw("SP:SPX");
    const ndx = getRaw("NASDAQ:NDX");
    const aapl = getRaw("NASDAQ:AAPL");
    const line1 = [
      spx ? `🇺🇸 SPX: ${fmtNumDecimals(spx.price, 0)}` : "",
      ndx ? `📊 NDX: ${fmtNumDecimals(ndx.price, 0)}` : "",
      aapl ? `🍎 AAPL: $${fmtNumDecimals(aapl.price, 2)}` : "",
    ].filter(Boolean).join("  |  ");
    const desc = `${line1 || "شاخص‌ها و سهام بورس آمریکا"}\n🏛 لیست کامل ۱۳ شاخص و سهم برتر وال‌استریت`;
    return makeArticleResult("pack_stocks", "📈 𝗨𝗦 𝗦𝘁𝗼𝗰𝗸𝘀 • سهام آمریکا", desc, lines.join("\n"), "us_stocks.jpg");
  };

  const packs = [
    {
      keys: "تومان دیجیتال نوبیتکس کریپتو ارز toman crypto nobitex tmn",
      build: buildTomanDigitalCard,
    },
    {
      keys: "usdt تتر دیجیتال دلار کریپتو تتر crypto binance btc eth",
      build: buildUsdtDigitalCard,
    },
    {
      keys: "طلا دلار سکه آبشده مثقال انس نفت تومان gold coin usd tgju",
      build: buildGoldUsdCard,
    },
    {
      keys: "فارکس جفت ارز انس طلا شاخص دلار یورو پوند ین نفت forex fx eurusd gbpusd dxy xauusd usd",
      build: buildForexCard,
    },
    {
      keys: "سهام آمریکا وال استریت شاخص نزدک داوجونز اپل تسلا انویدیا مایکروسافت آمازون گوگل متا stocks spx ndx aapl tsla nvda",
      build: buildStocksCard,
    },
  ];

  const results = !q
    ? packs.map((p) => p.build())
    : packs
        .filter((p) => p.keys.includes(q) || q.split(/\s+/).some((w) => w && p.keys.includes(w)))
        .map((p) => p.build());

  // Fallback to all 5 packs if custom search didn't match a keyword directly
  const finalResults = results.length > 0 ? results : packs.map((p) => p.build());
  await answerInlineQuery(iq.id, finalResults, 15, { isPersonal: true });
}
