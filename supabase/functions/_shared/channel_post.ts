import { fetchChannelRawMaps } from "./prices.ts";
import { getLocalParts } from "./timezone.ts";
import { InlineButton } from "./types.ts";

const CHANNEL_TV_TICKERS = [
  "OANDA:XAUUSD",
  "NYMEX:CL1!",
  "BINANCE:BTCUSDT",
  "BINANCE:ETHUSDT",
  "BINANCE:PAXGUSDT",
  "BINANCE:SHIBUSDT",
  "BINANCE:DOGEUSDT",
  "BINANCE:ADAUSDT",
  "BINANCE:TRXUSDT",
  "BINANCE:XRPUSDT",
  "BINANCE:SOLUSDT",
  "BINANCE:SUSDT",
  "BINANCE:BNBUSDT",
  "BINANCE:NOTUSDT",
  "BINANCE:DOGSUSDT",
];

function toPersianDigits(input: string): string {
  const fa = "۰۱۲۳۴۵۶۷۸۹";
  return input.replace(/\d/g, (d) => fa[Number(d)]);
}

function dotAndPctEn(pct: number | null | undefined): { dot: string; pctText: string } {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return { dot: "🤍", pctText: "" };
  }
  const absStr = Math.abs(pct).toFixed(2);
  if (pct > 0) {
    return { dot: "💚", pctText: ` <i>(\u200E↑${absStr}%)</i>` };
  }
  if (pct < 0) {
    return { dot: "❤️", pctText: ` <i>(\u200E↓${absStr}%)</i>` };
  }
  return { dot: "🤍", pctText: ` <i>(0.00%)</i>` };
}

function dotAndPctFa(pct: number | null | undefined): { dot: string; pctText: string } {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return { dot: "🤍", pctText: "" };
  }
  const absFa = toPersianDigits(Math.abs(pct).toFixed(2));
  if (pct > 0) {
    return { dot: "💚", pctText: ` <i>(\u200E↑${absFa}٪\u200F)</i>` };
  }
  if (pct < 0) {
    return { dot: "❤️", pctText: ` <i>(\u200E↓${absFa}٪\u200F)</i>` };
  }
  return { dot: "🤍", pctText: ` <i>(${toPersianDigits("0.00")}٪)</i>` };
}

function fmtUsdEn(price: number): string {
  if (price >= 100) {
    return `$${Math.round(price).toLocaleString("en-US")}`;
  }
  if (price >= 1) {
    return `$${price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (price >= 0.01) {
    return `$${price.toFixed(3)}`;
  }
  if (price >= 0.0001) {
    return `$${price.toFixed(4)}`;
  }
  return `$${price.toFixed(7).replace(/0+$/, "")}`;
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
  const num = toman >= 10
    ? Math.round(toman).toLocaleString("en-US")
    : toman.toFixed(1);
  return `${toPersianDigits(num)} تومان`;
}

function formatJalaliTimestampFa(date: Date, tz: string): string {
  const p = getLocalParts(date, tz);
  const jalaliDate = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  return `${jalaliDate} – ${toPersianDigits(p.timeStr)}`;
}

export async function buildTimePriceChannelPost(
  channelHandle = "@TimePrice7",
  tz = "Asia/Tehran",
  buttonStyle: "danger" | "success" = "success",
): Promise<{ text: string; keyboard: InlineButton[][] }> {
  const { tgMap, tvMap, nbMap } = await fetchChannelRawMaps(CHANNEL_TV_TICKERS);

  const getRaw = (id: string) => {
    if (id.startsWith("TG:")) return tgMap.get(id);
    if (id.startsWith("NB:")) return nbMap.get(id);
    return tvMap.get(id);
  };

  const lines: string[] = [];

  // 1. Key Market Spotlight (no extra headers)
  const spotItems: Array<{ label: string; id: string; isUsd: boolean }> = [
    { label: "بیت‌کوین", id: "BINANCE:BTCUSDT", isUsd: true },
    { label: "انس طلا", id: "OANDA:XAUUSD", isUsd: true },
    { label: "نفت برنت", id: "TG:oil_brent", isUsd: true },
    { label: "دلار آزاد", id: "TG:price_dollar_rl", isUsd: false },
  ];

  for (const s of spotItems) {
    const q = getRaw(s.id);
    if (!q) continue;
    const { dot } = dotAndPctFa(q.changePct);
    const val = s.isUsd ? fmtDollarFa(q.price) : fmtTomanFa(q.price);
    lines.push(`${dot} ${s.label}: <b>${val}</b>`);
  }

  lines.push(``);

  // 2. USD / USDT Crypto prices
  const usdCoins: Array<{ name: string; id: string; mult?: number }> = [
    { name: "BTC", id: "BINANCE:BTCUSDT" },
    { name: "ETH", id: "BINANCE:ETHUSDT" },
    { name: "PAXG", id: "BINANCE:PAXGUSDT" },
    { name: "SHIB (1K)", id: "BINANCE:SHIBUSDT", mult: 1000 },
    { name: "DOGE", id: "BINANCE:DOGEUSDT" },
    { name: "ADA", id: "BINANCE:ADAUSDT" },
    { name: "TRX", id: "BINANCE:TRXUSDT" },
    { name: "XRP", id: "BINANCE:XRPUSDT" },
    { name: "SOL", id: "BINANCE:SOLUSDT" },
    { name: "S", id: "BINANCE:SUSDT" },
    { name: "GRAM", id: "NB:gram-usdt" },
    { name: "BNB", id: "BINANCE:BNBUSDT" },
    { name: "NOT", id: "BINANCE:NOTUSDT" },
    { name: "DOGS", id: "BINANCE:DOGSUSDT" },
  ];

  for (const c of usdCoins) {
    const q = getRaw(c.id);
    if (!q) continue;
    const { dot, pctText } = dotAndPctEn(q.changePct);
    const val = fmtUsdEn(q.price * (c.mult ?? 1));
    lines.push(`${dot} ${c.name}: <b>${val}</b>${pctText}`);
  }

  lines.push(``);

  // 3. Toman Crypto prices (Nobitex)
  const tomanCoins: Array<{ name: string; id: string }> = [
    { name: "تتر", id: "NB:usdt-rls" },
    { name: "بیت‌کوین", id: "NB:btc-rls" },
    { name: "اتریوم", id: "NB:eth-rls" },
    { name: "پکس‌گلد", id: "NB:paxg-rls" },
    { name: "شیبا", id: "NB:1k_shib-rls" },
    { name: "دوج‌کوین", id: "NB:doge-rls" },
    { name: "کاردانو", id: "NB:ada-rls" },
    { name: "ترون", id: "NB:trx-rls" },
    { name: "ریپل", id: "NB:xrp-rls" },
    { name: "سولانا", id: "NB:sol-rls" },
    { name: "سونیک", id: "NB:s-rls" },
    { name: "گرام", id: "NB:gram-rls" },
    { name: "بایننس‌کوین", id: "NB:bnb-rls" },
    { name: "نات‌کوین", id: "NB:not-rls" },
    { name: "داگز", id: "NB:dogs-rls" },
    { name: "ایکس‌امپایر", id: "NB:x-rls" },
  ];

  for (const c of tomanCoins) {
    const q = getRaw(c.id);
    if (!q) continue;
    const { dot, pctText } = dotAndPctFa(q.changePct);
    lines.push(`${dot} ${c.name}: <b>${fmtTomanFa(q.price)}</b>${pctText}`);
  }

  // 4. Expandable Gold & Coins section (TGJU)
  const goldRows: string[] = [];
  const goldItems: Array<{ name: string; id: string; isUsd?: boolean }> = [
    { name: "طلای ۱۸ عیار", id: "TG:geram18" },
    { name: "طلای ۲۴ عیار", id: "TG:geram24" },
    { name: "طلای آبشده نقدی", id: "TG:gold_melted_transfer" },
    { name: "انس طلا", id: "OANDA:XAUUSD", isUsd: true },
    { name: "سکه امامی", id: "TG:sekee" },
    { name: "سکه بهار آزادی", id: "TG:sekeb" },
    { name: "نیم‌سکه", id: "TG:nim" },
    { name: "ربع‌سکه", id: "TG:rob" },
    { name: "سکه گرمی", id: "TG:gerami" },
  ];

  for (const g of goldItems) {
    const q = getRaw(g.id);
    if (!q) continue;
    const { dot, pctText } = dotAndPctFa(q.changePct);
    const val = g.isUsd ? fmtDollarFa(q.price) : fmtTomanFa(q.price);
    goldRows.push(`${dot} ${g.name}: <b>${val}</b>${pctText}`);
  }

  if (goldRows.length > 0) {
    lines.push(``);
    lines.push(`<blockquote expandable>💛 <b>قیمت طلا و سکه (کلیک کنید)</b>\n\n${goldRows.join("\n")}</blockquote>`);
  }

  const stamp = formatJalaliTimestampFa(new Date(), tz);
  lines.push(``);
  lines.push(`\u200F⏱ ${stamp}`);
  lines.push(``);
  lines.push(`<b>🔗 کانال قیمت لحظه‌ای | طلا، ارز :</b>`);
  lines.push(`<blockquote>${channelHandle}</blockquote>`);

  const keyboard: InlineButton[][] = [
    [
      {
        text: "🤖 ربات قیمت لحظه‌ای",
        url: "https://t.me/Trade_CalenderBOT",
        style: buttonStyle,
      },
    ],
  ];

  return { text: lines.join("\n"), keyboard };
}
