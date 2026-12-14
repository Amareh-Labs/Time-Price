import {
  ALL_CURRENCIES,
  ALL_IMPACTS,
  AppRelease,
  BotUser,
  CalendarMode,
  CURRENCY_FLAGS,
  CURRENCY_NAMES_FA,
  EconomicEvent,
  IMPACT_META,
  ImpactLevel,
  InlineButton,
  PriceTargetAlert,
  SESSION_PRESETS,
  SyncState,
  TIMEZONE_PRESETS,
  WEEKDAY_NAMES_FA,
} from "./types.ts";
import { AdminStats, ChannelSchedule } from "./db.ts";
import {
  addCalendarDays,
  formatCountdownFa,
  formatJalaliAndGregorian,
  formatShortDateFa,
  formatTimeAgoFa,
  getLocalParts,
} from "./timezone.ts";
import { escapeHtml } from "./telegram.ts";
import {
  ASSET_BY_ID,
  CATEGORY_META,
  formatQuotePrice,
  MARKET_CATALOG,
  MarketAsset,
  MarketCategory,
  MarketQuote,
} from "./prices.ts";

export function isAdminChat(chatId: number): boolean {
  const raw = Deno.env.get("ADMIN_CHAT_IDS")?.trim() || "8510672933";
  const ids = raw
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n !== 0);
  return ids.includes(chatId);
}

const IMPACT_ORDER: Record<ImpactLevel, number> = {
  High: 0,
  Medium: 1,
  Low: 2,
  Holiday: 3,
};

export function sortEvents(events: EconomicEvent[]): EconomicEvent[] {
  return [...events].sort((a, b) => {
    const ta = Date.parse(a.event_time_utc);
    const tb = Date.parse(b.event_time_utc);
    if (ta !== tb) return ta - tb;
    const ia = IMPACT_ORDER[a.impact] ?? 9;
    const ib = IMPACT_ORDER[b.impact] ?? 9;
    if (ia !== ib) return ia - ib;
    return a.currency.localeCompare(b.currency);
  });
}

export function formatEventTimeLocal(ev: EconomicEvent, tz: string): string {
  if (ev.is_time_masked) {
    if (/tentative/i.test(ev.time_label)) return "نامشخص (Tentative)";
    return "کل روز (All Day)";
  }
  const parts = getLocalParts(new Date(ev.event_time_utc), tz);
  return parts.timeStr;
}

export function formatSingleEventBlock(ev: EconomicEvent, tz: string): string {
  const imp = IMPACT_META[ev.impact] ?? IMPACT_META.Low;
  const flag = CURRENCY_FLAGS[ev.currency] ?? "🏳️";
  const currFa = CURRENCY_NAMES_FA[ev.currency] ?? ev.currency;
  const timeStr = formatEventTimeLocal(ev, tz);
  const title = escapeHtml(ev.title);
  const isPast = Date.parse(ev.event_time_utc) <= Date.now();

  const lines: string[] = [];
  lines.push(`${imp.badge} <b>خبر ${imp.fa}</b>`);
  lines.push(
    `${flag} <b>${escapeHtml(currFa)} (${escapeHtml(ev.currency)})</b>  •  🕒 ساعت <b>${timeStr}</b>`,
  );
  lines.push(`📌 <b>موضوع:</b> ${title}`);

  if (ev.actual) {
    if (ev.actual_better_worse === 1) {
      lines.push(
        `✨ <b>نتیجه اعلام‌شده (واقعی):</b> 🟢 <b>${escapeHtml(ev.actual)}</b> <i>(بهتر از پیش‌بینی 📈)</i>`,
      );
    } else if (ev.actual_better_worse === 2) {
      lines.push(
        `✨ <b>نتیجه اعلام‌شده (واقعی):</b> 🔴 <b>${escapeHtml(ev.actual)}</b> <i>(ضعیف‌تر از پیش‌بینی 📉)</i>`,
      );
    } else {
      lines.push(`✨ <b>نتیجه اعلام‌شده (واقعی):</b> ⚪ <b>${escapeHtml(ev.actual)}</b>`);
    }
  } else if (ev.impact !== "Holiday" && !ev.is_time_masked && !isPast) {
    lines.push(`⏳ <b>نتیجه اعلام‌شده:</b> <i>هنوز منتشر نشده</i>`);
  }

  if (ev.forecast) {
    lines.push(`🎯 <b>پیش‌بینی کارشناسان:</b> <code>${escapeHtml(ev.forecast)}</code>`);
  }
  if (ev.previous) {
    const rev = ev.revision ? ` <i>(اصلاح‌شده به ${escapeHtml(ev.revision)})</i>` : "";
    lines.push(`⏪ <b>عدد دوره قبل:</b> <code>${escapeHtml(ev.previous)}</code>${rev}`);
  }

  if (ev.impact === "Holiday") {
    lines.push(`🏦 <i>به دلیل تعطیلی بانک، حجم معاملات این ارز ممکن است کم باشد.</i>`);
  }

  return lines.join("\n");
}

export interface RenderedView {
  text: string;
  keyboard: InlineButton[][];
}

export function renderDashboard(
  user: BotUser,
  _syncState: SyncState,
  todayEvents: EconomicEvent[],
  nextEvent: EconomicEvent | null,
  miniAppUrlOverride?: string,
): RenderedView {
  const now = new Date();
  const localNow = getLocalParts(now, user.timezone);
  const dateHeader = formatJalaliAndGregorian(now, user.timezone);
  const sortedToday = sortEvents(todayEvents);

  const greetTarget = user.first_name
    ? `<b>${escapeHtml(user.first_name)}</b> عزیز`
    : "تریدر عزیز";

  let nextLine = "⏭️ <b>خبر پیش‌رو:</b> فعلاً خبری در صف نیست 🌿";
  if (nextEvent) {
    const imp = IMPACT_META[nextEvent.impact];
    const flag = CURRENCY_FLAGS[nextEvent.currency] ?? "🏳️";
    const currFa = CURRENCY_NAMES_FA[nextEvent.currency] ?? nextEvent.currency;
    const countdown = formatCountdownFa(nextEvent.event_time_utc, now.getTime());
    const t = formatEventTimeLocal(nextEvent, user.timezone);
    nextLine =
      `⏭️ <b>خبر پیش‌رو (${countdown}):</b>\n` +
      `   ${imp.badge} <b>${t}</b> • ${flag} <b>${escapeHtml(currFa)}</b>\n` +
      `   📌 ${escapeHtml(nextEvent.title)}`;
  }

  const showWelcome = !user.welcome_shown;
  const textParts: string[] = [
    `⚡️💎 <b>داشبورد ربات قیمت لحظه‌ای</b>`,
    `🗓 ${dateHeader}  •  🕒 <b>${localNow.timeStr}</b>`,
    ``,
  ];
  if (showWelcome) {
    textParts.push(
      `👋 سلام ${greetTarget}! به ربات <b>قیمت لحظه‌ای | طلا، ارز</b> خوش آمدید ✨`,
      `اینجا نرخ لحظه‌ای طلا، سکه، دلار، رمزارز، فارکس و سهام آمریکا را همراه با تقویم اقتصادی و هشدار تارگت قیمت در اختیار دارید.`,
      ``,
    );
  }
  textParts.push(
    `💬 <b>ارسال قیمت داخل گروه‌ها (بدون اد کردن ربات):</b>`,
    `در هر گروه عمومی یا خصوصی فقط بنویسید: <code>@Trade_CalenderBOT </code> (با یک فاصله) تا لیست ۵ دسته‌ای قیمت‌ها باز شود و همان‌جا بفرستید!`,
    ``,
    `📅 <b>اخبار اقتصادی امروز:</b> <b>${sortedToday.length}</b> خبر`,
    nextLine,
    ``,
    `👇 <i>از دکمه‌های زیر بخش مورد نظر را انتخاب کنید:</i>`,
  );
  const text = textParts.join("\n");

  const keyboard: InlineButton[][] = [
    [
      {
        text: `📰 اخبار اقتصادی (${sortedToday.length})`,
        callback_data: "menu:news",
        style: "primary",
      },
      {
        text: "💹 قیمت لحظه‌ای بازار",
        callback_data: "prices:view",
        style: "success",
      },
    ],
    [
      {
        text: "🎯 هشدار تارگت قیمت",
        callback_data: "menu:price_targets",
        style: "success",
      },
      {
        text: "⚙️ تنظیمات",
        callback_data: "menu:settings",
        style: "primary",
      },
    ],
    [
      {
        text: "📱 اپلیکیشن اندروید (کد اتصال / APK)",
        callback_data: "menu:app",
        style: "primary",
      },
    ],
  ];

  if (isAdminChat(user.chat_id)) {
    keyboard.push([
      {
        text: "🛠 پنل مدیریت ادمین",
        callback_data: "admin:menu",
        style: "danger",
      },
    ]);
  }

  const miniAppUrl = (miniAppUrlOverride ?? Deno.env.get("MINI_APP_URL"))?.trim();
  if (miniAppUrl) {
    keyboard.push([
      {
        text: "🚀 باز کردن مینی‌اپ شیشه‌ای",
        web_app: { url: miniAppUrl },
        style: "success",
      },
    ]);
  }

  return { text, keyboard };
}

export function renderNewsHubMenu(
  user: BotUser,
  todayCount: number,
): RenderedView {
  const now = new Date();
  const text = [
    `📰 <b>مرکز اخبار و تقویم اقتصادی</b>`,
    `🗓 ${formatJalaliAndGregorian(now, user.timezone)}`,
    ``,
    `بازه زمانی مورد نظرتان برای مشاهده اخبار اقتصادی را انتخاب کنید:`,
  ].join("\n");

  const keyboard: InlineButton[][] = [
    [
      { text: `📅 اخبار امروز (${todayCount})`, callback_data: "cal:today:0", style: "success" },
      { text: "📆 اخبار فردا", callback_data: "cal:tomorrow:0", style: "primary" },
    ],
    [
      { text: "🗓 تقویم این هفته", callback_data: "cal:week:0", style: "primary" },
      { text: "⏩ تقویم هفته آینده", callback_data: "cal:nextweek:0", style: "primary" },
    ],
    [
      { text: "⏪ اخبار دیروز", callback_data: "cal:yesterday:0", style: "primary" },
      { text: "⏭️ خبرهای پیش‌رو", callback_data: "cal:upcoming:0", style: "primary" },
    ],
    [
      { text: "📆 انتخاب بازه زمانی دلخواه", callback_data: "menu:range", style: "success" },
    ],
    [
      { text: "🏠 بازگشت به داشبورد", callback_data: "menu:dashboard", style: "primary" },
    ],
  ];

  return { text, keyboard };
}

export function renderCalendarPage(
  mode: CalendarMode,
  events: EconomicEvent[],
  user: BotUser,
  page = 0,
  rangeLabel?: { start: string; end: string },
): RenderedView {
  const sorted = sortEvents(events);
  const now = new Date();
  const todayStr = getLocalParts(now, user.timezone).dateStr;

  let title = "";
  if (mode === "today") {
    title = `📅 <b>اخبار اقتصادی امروز</b>\n🗓 ${formatJalaliAndGregorian(now, user.timezone)}`;
  } else if (mode === "tomorrow") {
    const tomDate = new Date(now.getTime() + 86_400_000);
    title = `📆 <b>اخبار اقتصادی فردا</b>\n🗓 ${formatJalaliAndGregorian(tomDate, user.timezone)}`;
  } else if (mode === "yesterday") {
    const yestDate = new Date(now.getTime() - 86_400_000);
    title = `⏪ <b>اخبار اقتصادی دیروز</b>\n🗓 ${formatJalaliAndGregorian(yestDate, user.timezone)}`;
  } else if (mode === "week") {
    title = `🗓 <b>تقویم اقتصادی این هفته</b>`;
  } else if (mode === "nextweek") {
    title = `⏩ <b>تقویم اقتصادی هفته آینده</b>`;
  } else if (mode === "range" && rangeLabel) {
    const sFa = formatShortDateFa(rangeLabel.start, user.timezone);
    const eFa = formatShortDateFa(rangeLabel.end, user.timezone);
    title = rangeLabel.start === rangeLabel.end
      ? `📆 <b>اخبار تاریخ انتخاب‌شده</b>\n🗓 ${sFa}`
      : `📆 <b>تقویم بازه زمانی انتخاب‌شده</b>\n🔹 از: ${sFa}\n🔹 تا: ${eFa}`;
  } else {
    title = `⏭️ <b>اخبار پیش‌رو از همین لحظه</b>`;
  }

  const PAGE_SIZE = 5;
  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const slice = sorted.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const bodyLines: string[] = [
    title,
    `🕒 <i>ساعت‌ها به وقت ${escapeHtml(user.timezone)}</i>`,
    `━━━━━━━━━━━━━━━━━━`,
    "",
  ];

  if (slice.length === 0) {
    bodyLines.push("🌿 <b>خبری در این بازه زمانی یافت نشد!</b>");
    bodyLines.push("");
    bodyLines.push("✨ می‌توانید روز، هفته یا بازه زمانی دیگری را از دکمه‌های زیر انتخاب کنید.");
  } else {
    let lastDayStr = "";
    const showDayHeaders =
      mode === "week" || mode === "nextweek" || mode === "upcoming" || mode === "range";

    for (let idx = 0; idx < slice.length; idx++) {
      const ev = slice[idx];
      const evLocalDate = getLocalParts(new Date(ev.event_time_utc), user.timezone).dateStr;
      if (showDayHeaders && evLocalDate !== lastDayStr) {
        lastDayStr = evLocalDate;
        const dayTag = evLocalDate === todayStr
          ? " 🌟 (امروز)"
          : evLocalDate === addCalendarDays(todayStr, 1)
          ? " 🌅 (فردا)"
          : evLocalDate === addCalendarDays(todayStr, -1)
          ? " ⏪ (دیروز)"
          : "";
        bodyLines.push(
          `╔══ 📆 <b>${formatJalaliAndGregorian(new Date(ev.event_time_utc), user.timezone)}${dayTag}</b> ══╗`,
        );
        bodyLines.push("");
      }

      bodyLines.push(formatSingleEventBlock(ev, user.timezone));
      if (idx < slice.length - 1) {
        bodyLines.push("┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈");
      }
    }

    bodyLines.push("");
    bodyLines.push(
      `📄 صفحه <b>${safePage + 1}</b> از <b>${totalPages}</b>  •  مجموع: <b>${sorted.length}</b> خبر`,
    );
  }

  // Strictly NO settings buttons inside news views!
  const keyboard: InlineButton[][] = [];
  if (totalPages > 1) {
    const navRow: InlineButton[] = [];
    if (safePage > 0) {
      navRow.push({
        text: "⬅️ صفحه قبل",
        callback_data: `cal:${mode}:${safePage - 1}`,
        style: "primary",
      });
    }
    if (safePage < totalPages - 1) {
      navRow.push({
        text: "➡️ صفحه بعد",
        callback_data: `cal:${mode}:${safePage + 1}`,
        style: "primary",
      });
    }
    keyboard.push(navRow);
  }

  keyboard.push([
    {
      text: "⏪ دیروز",
      callback_data: "cal:yesterday:0",
      style: mode === "yesterday" ? "success" : "primary",
    },
    {
      text: "📅 امروز",
      callback_data: "cal:today:0",
      style: mode === "today" ? "success" : "primary",
    },
    {
      text: "📆 فردا",
      callback_data: "cal:tomorrow:0",
      style: mode === "tomorrow" ? "success" : "primary",
    },
  ]);

  keyboard.push([
    {
      text: "🗓 این هفته",
      callback_data: "cal:week:0",
      style: mode === "week" ? "success" : "primary",
    },
    {
      text: "⏩ هفته آینده",
      callback_data: "cal:nextweek:0",
      style: mode === "nextweek" ? "success" : "primary",
    },
    {
      text: "📆 بازه زمانی",
      callback_data: "menu:range",
      style: mode === "range" ? "success" : "primary",
    },
  ]);

  keyboard.push([
    {
      text: "🔄 بروزرسانی خبرها",
      callback_data: `calrefresh:${mode}:${safePage}`,
      style: "success",
    },
    {
      text: "📰 منوی اخبار",
      callback_data: "menu:news",
      style: "primary",
    },
    {
      text: "🏠 داشبورد",
      callback_data: "menu:dashboard",
      style: "primary",
    },
  ]);

  return { text: bodyLines.join("\n"), keyboard };
}

export function renderRangeMenu(user: BotUser): RenderedView {
  const activeRange = user.ui_state?.range_start && user.ui_state?.range_end
    ? `\n📌 آخرین بازه انتخاب‌شده: <code>${user.ui_state.range_start}</code> تا <code>${user.ui_state.range_end}</code>`
    : "";

  const text = [
    `📆 <b>انتخاب بازه زمانی تقویم اقتصادی</b>`,
    ``,
    `از اینجا می‌توانید اخبار <b>روزهای گذشته</b>، <b>هفته قبل</b>، <b>هفته آینده</b> یا هر <b>بازه تاریخ دلخواه</b> (شمسی یا میلادی) را ببینید ✨${activeRange}`,
  ].join("\n");

  const keyboard: InlineButton[][] = [
    [
      { text: "⏪ دیروز", callback_data: "cal:yesterday:0", style: "primary" },
      { text: "📆 ۳ روز گذشته", callback_data: "range:preset:last3", style: "primary" },
    ],
    [
      { text: "◀️ هفته گذشته", callback_data: "range:preset:lastweek", style: "primary" },
      { text: "📅 ۷ روز گذشته تا امروز", callback_data: "range:preset:last7", style: "primary" },
    ],
    [
      { text: "⏩ هفته آینده", callback_data: "cal:nextweek:0", style: "success" },
      { text: "📆 ۱۴ روز آینده", callback_data: "range:preset:next14", style: "success" },
    ],
    [
      { text: "✏️ ورود تاریخ یا بازه دلخواه", callback_data: "range:custom", style: "success" },
    ],
    [
      { text: "📰 منوی اخبار", callback_data: "menu:news", style: "primary" },
      { text: "🏠 داشبورد", callback_data: "menu:dashboard", style: "primary" },
    ],
  ];

  return { text, keyboard };
}

export function renderSettingsMenu(user: BotUser): RenderedView {
  const text = [
    `⚙️ <b>بخش تنظیمات ربات</b>`,
    ``,
    `از این بخش می‌توانید تمام تنظیمات ربات را شخصی‌سازی کنید:`,
    `• 💱 <b>ارزها:</b> ${user.currencies.length > 0 ? escapeHtml(user.currencies.join("، ")) : "هیچ"}`,
    `• 🔥 <b>درجه اهمیت:</b> ${user.impacts.map((i) => IMPACT_META[i].emoji).join(" ") || "هیچ"}`,
    `• ⏰ <b>گزارش روزانه:</b> ${user.daily_enabled ? `🟢 ساعت <b>${user.daily_time}</b>` : `🔴 خاموش (${user.daily_time})`}`,
    `• 🔔 <b>یادآور قبل خبر:</b> ${user.reminder_enabled ? `🟢 <b>${user.reminder_minutes} دقیقه</b> قبل` : `🔴 خاموش (${user.reminder_minutes} دقیقه)`}`,
    `• 📢 <b>نتیجه لحظه‌ای خبر:</b> ${user.actual_alerts_enabled ? "🟢 فعال" : "🔴 خاموش"}`,
    `• 🕒 <b>سشن معاملاتی:</b> ${user.session_enabled ? `🟢 ${user.session_start} تا ${user.session_end}` : "🔴 خاموش"}`,
    `• 💹 <b>قیمت بازار:</b> ${user.price_enabled ? `🟢 هر ${user.price_interval_hours} ساعت (${user.price_symbols.length} نماد)` : "🔴 خاموش"}`,
    `• 🌐 <b>منطقه زمانی:</b> <code>${escapeHtml(user.timezone)}</code>`,
  ].join("\n");

  const keyboard: InlineButton[][] = [
    [
      {
        text: `🕒 سشن معاملاتی`,
        callback_data: "menu:session",
        style: user.session_enabled ? "success" : "danger",
      },
      {
        text: `💹 قیمت لحظه‌ای (${user.price_symbols.length})`,
        callback_data: "menu:prices",
        style: user.price_enabled ? "success" : "danger",
      },
    ],
    [
      {
        text: `🎯 هشدار تارگت قیمت`,
        callback_data: "menu:price_targets",
        style: "success",
      },
      {
        text: user.actual_alerts_enabled ? "📢 نتیجه خبر: 🟢 روشن" : "📢 نتیجه خبر: 🔴 خاموش",
        callback_data: "action:toggle_actual",
        style: user.actual_alerts_enabled ? "success" : "danger",
      },
    ],
    [
      {
        text: `💱 انتخاب ارزها (${user.currencies.length})`,
        callback_data: "menu:currencies",
        style: user.currencies.length > 0 ? "success" : "danger",
      },
      {
        text: `🔥 درجه اهمیت (${user.impacts.length})`,
        callback_data: "menu:impacts",
        style: user.impacts.length > 0 ? "success" : "danger",
      },
    ],
    [
      {
        text: `⏰ گزارش روزانه (${user.daily_time})`,
        callback_data: "menu:daily",
        style: user.daily_enabled ? "success" : "danger",
      },
      {
        text: `🔔 یادآور (${user.reminder_minutes} دقیقه)`,
        callback_data: "menu:reminder",
        style: user.reminder_enabled ? "success" : "danger",
      },
    ],
    [
      {
        text: `🌐 منطقه زمانی`,
        callback_data: "menu:timezone",
        style: "primary",
      },
      {
        text: "📤 ارسال گزارش امروز الان",
        callback_data: "action:send_daily_now",
        style: "success",
      },
    ],
    [
      {
        text: "❓ راهنمای ربات",
        callback_data: "menu:help",
        style: "primary",
      },
      {
        text: "🏠 بازگشت به داشبورد",
        callback_data: "menu:dashboard",
        style: "primary",
      },
    ],
  ];

  return { text, keyboard };
}

export function renderCurrencyMenu(user: BotUser): RenderedView {
  const selected = new Set(user.currencies);
  const text = [
    `💱 <b>انتخاب ارزهای تقویم اقتصادی</b>`,
    ``,
    `ارزهایی که دکمه آن‌ها <b>سبز (✅)</b> است برای شما نمایش داده و یادآوری می‌شوند.`,
    `روی هر ارز بزنید تا روشن یا خاموش شود:`,
    ``,
    `انتخاب فعلی: <b>${user.currencies.length > 0 ? user.currencies.join("، ") : "هیچ"}</b>`,
  ].join("\n");

  const keyboard: InlineButton[][] = [];
  for (let i = 0; i < ALL_CURRENCIES.length; i += 3) {
    const row: InlineButton[] = [];
    for (const c of ALL_CURRENCIES.slice(i, i + 3)) {
      const on = selected.has(c);
      row.push({
        text: `${on ? "✅" : "✖️"} ${CURRENCY_FLAGS[c] ?? ""} ${c}`,
        callback_data: `curr:toggle:${c}`,
        style: on ? "success" : "danger",
      });
    }
    keyboard.push(row);
  }

  keyboard.push([
    { text: "✅ انتخاب همه", callback_data: "curr:preset:all", style: "success" },
    { text: "⭐ ارزهای اصلی", callback_data: "curr:preset:majors", style: "primary" },
    { text: "🗑 هیچ‌کدام", callback_data: "curr:preset:none", style: "danger" },
  ]);
  keyboard.push([
    { text: "🔙 بازگشت به تنظیمات", callback_data: "menu:settings", style: "primary" },
    { text: "🏠 داشبورد", callback_data: "menu:dashboard", style: "primary" },
  ]);

  return { text, keyboard };
}

export function renderImpactMenu(user: BotUser): RenderedView {
  const selected = new Set(user.impacts);
  const text = [
    `🔥 <b>تنظیم درجه اهمیت اخبار (Impact)</b>`,
    ``,
    `در تقویم اقتصادی اخبار با این رنگ‌ها مشخص می‌شوند:`,
    `🔴 <b>خیلی مهم (High):</b> بیشترین نوسان بازار (مثل NFP، نرخ بهره، CPI)`,
    `🟠 <b>متوسط (Medium):</b> تاثیر متوسط روی بازار`,
    `🟡 <b>کم (Low):</b> نوسان محدودتر`,
    `⚪ <b>تعطیلی بانک (Holiday):</b> تعطیلات رسمی بانکی`,
    ``,
    `دکمه‌های <b>سبز (✅)</b> فعال و <b>قرمز (✖️)</b> غیرفعال هستند:`,
  ].join("\n");

  const keyboard: InlineButton[][] = ALL_IMPACTS.map((imp) => {
    const on = selected.has(imp);
    const meta = IMPACT_META[imp];
    return [
      {
        text: `${on ? "✅" : "✖️"} ${meta.emoji} ${meta.fa}`,
        callback_data: `imp:toggle:${imp}`,
        style: on ? "success" : "danger",
      },
    ];
  });

  keyboard.push([
    { text: "🔴 فقط خیلی مهم", callback_data: "imp:preset:high", style: "danger" },
    { text: "🔥 مهم + متوسط", callback_data: "imp:preset:high_med", style: "success" },
  ]);
  keyboard.push([
    { text: "🌐 انتخاب همه", callback_data: "imp:preset:all", style: "primary" },
    { text: "🔙 بازگشت به تنظیمات", callback_data: "menu:settings", style: "primary" },
  ]);

  return { text, keyboard };
}

export function renderDailySettingsMenu(user: BotUser): RenderedView {
  const text = [
    `⏰ <b>تنظیمات گزارش خودکار روزانه</b>`,
    ``,
    `ربات هر روز رأس ساعت انتخاب‌شده، تمام اخبار آن روز را با شکل ساده و مرتب برایتان می‌فرستد ☀️`,
    ``,
    `• وضعیت فعلی: ${user.daily_enabled ? "🟢 <b>فعال</b>" : "🔴 <b>غیرفعال</b>"}`,
    `• ساعت ارسال: <b>${user.daily_time}</b> (به وقت <code>${escapeHtml(user.timezone)}</code>)`,
  ].join("\n");

  const presets = ["07:00", "08:00", "09:00", "10:00", "11:00", "12:00", "14:00", "16:00", "20:00"];
  const keyboard: InlineButton[][] = [
    [
      {
        text: user.daily_enabled ? "🟢 گزارش روزانه: فعال (کلیک برای خاموش)" : "🔴 گزارش روزانه: غیرفعال (کلیک برای روشن)",
        callback_data: "daily:toggle",
        style: user.daily_enabled ? "success" : "danger",
      },
    ],
  ];

  for (let i = 0; i < presets.length; i += 3) {
    keyboard.push(
      presets.slice(i, i + 3).map((t) => ({
        text: user.daily_time === t ? `✅ ${t}` : `🕒 ${t}`,
        callback_data: `daily:set:${t}`,
        style: user.daily_time === t ? "success" : "primary",
      })),
    );
  }

  keyboard.push([
    { text: "✏️ ورود ساعت دلخواه (HH:MM)", callback_data: "daily:custom", style: "primary" },
    { text: "📤 ارسال گزارش امروز الان", callback_data: "action:send_daily_now", style: "success" },
  ]);
  keyboard.push([
    { text: "🔙 بازگشت به تنظیمات", callback_data: "menu:settings", style: "primary" },
    { text: "🏠 داشبورد", callback_data: "menu:dashboard", style: "primary" },
  ]);

  return { text, keyboard };
}

export function renderReminderSettingsMenu(user: BotUser): RenderedView {
  const text = [
    `🔔 <b>تنظیمات یادآور قبل از انتشار خبر</b>`,
    ``,
    `قبل از انتشار هر خبر مطابق فیلتر شما، ربات هشدار فوری ارسال می‌کند 🚨`,
    `<i>(اخباری که ساعت دقیق ندارند مثل All Day / Tentative یادآور اشتباه نمی‌فرستند.)</i>`,
    ``,
    `• وضعیت فعلی: ${user.reminder_enabled ? "🟢 <b>فعال</b>" : "🔴 <b>غیرفعال</b>"}`,
    `• زمان یادآور: <b>${user.reminder_minutes} دقیقه</b> قبل از خبر`,
  ].join("\n");

  const presets = [5, 10, 15, 30, 45, 60];
  const keyboard: InlineButton[][] = [
    [
      {
        text: user.reminder_enabled ? "🟢 یادآور قبل خبر: فعال (کلیک برای خاموش)" : "🔴 یادآور قبل خبر: غیرفعال (کلیک برای روشن)",
        callback_data: "rem:toggle",
        style: user.reminder_enabled ? "success" : "danger",
      },
    ],
    presets.slice(0, 3).map((m) => ({
      text: user.reminder_minutes === m ? `✅ ${m} دقیقه` : `⏱ ${m} دقیقه`,
      callback_data: `rem:set:${m}`,
      style: user.reminder_minutes === m ? "success" : "primary",
    })),
    presets.slice(3, 6).map((m) => ({
      text: user.reminder_minutes === m ? `✅ ${m} دقیقه` : `⏱ ${m} دقیقه`,
      callback_data: `rem:set:${m}`,
      style: user.reminder_minutes === m ? "success" : "primary",
    })),
    [
      { text: "✏️ ورود دقیقه دلخواه (۱ تا ۲۴۰)", callback_data: "rem:custom", style: "primary" },
    ],
    [
      { text: "🔙 بازگشت به تنظیمات", callback_data: "menu:settings", style: "primary" },
      { text: "🏠 داشبورد", callback_data: "menu:dashboard", style: "primary" },
    ],
  ];

  return { text, keyboard };
}

export function renderTimezoneMenu(user: BotUser): RenderedView {
  const nowStr = getLocalParts(new Date(), user.timezone).timeStr;
  const text = [
    `🌐 <b>تنظیم منطقه زمانی (Timezone)</b>`,
    ``,
    `تمام ساعت‌های اخبار و ساعت گزارش روزانه بر اساس منطقه زمانی شما محاسبه می‌شوند.`,
    `• منطقه زمانی فعلی: <code>${escapeHtml(user.timezone)}</code> (ساعت الان: <b>${nowStr}</b>)`,
  ].join("\n");

  const keyboard: InlineButton[][] = TIMEZONE_PRESETS.map((p) => [
    {
      text: user.timezone === p.tz ? `✅ ${p.label}` : p.label,
      callback_data: `tz:set:${p.tz}`,
      style: user.timezone === p.tz ? "success" : "primary",
    },
  ]);

  keyboard.push([
    { text: "✏️ ورود تایم‌زون دلخواه", callback_data: "tz:custom", style: "primary" },
  ]);
  keyboard.push([
    { text: "🔙 بازگشت به تنظیمات", callback_data: "menu:settings", style: "primary" },
    { text: "🏠 داشبورد", callback_data: "menu:dashboard", style: "primary" },
  ]);

  return { text, keyboard };
}

export function renderHelpView(): RenderedView {
  const text = [
    `📖 <b>راهنمای ساده ربات قیمت لحظه‌ای</b>`,
    ``,
    `🔹 <b>نتیجه اعلام‌شده (Actual):</b> عددی که لحظه انتشار خبر واقعاً اعلام شده است. 🟢 یعنی بهتر از انتظار بازار و 🔴 یعنی ضعیف‌تر از انتظار.`,
    `🔹 <b>پیش‌بینی (Forecast):</b> عددی که تحلیلگران انتظار داشتند اعلام شود.`,
    `🔹 <b>عدد دوره قبل (Previous):</b> عددی که دفعه قبل منتشر شده بود.`,
    ``,
    `⏰ <b>گزارش روزانه:</b> هر روز رأس ساعت دلخواه (پیش‌فرض ۱۰:۰۰) اخبار همان روز برایتان ارسال می‌شود.`,
    `🔔 <b>یادآور قبل خبر:</b> پیش‌فرض ۱۵ دقیقه قبل از خبر به شما خبر می‌دهد تا آماده باشید.`,
    `📆 <b>بازه زمانی:</b> می‌توانید اخبار دیروز، هفته قبل، هفته آینده یا هر تاریخ شمسی/میلادی دلخواه را ببینید.`,
    `💬 <b>ارسال قیمت در گروه‌ها:</b> در هر گروه عمومی یا خصوصی تایپ کنید <code>@Trade_CalenderBOT </code> تا لیست قیمت‌ها بالا بیاید.`,
    ``,
    `<b>دستورات سریع:</b>`,
    `/start — داشبورد اصلی`,
    `/today — اخبار امروز`,
    `/tomorrow — اخبار فردا`,
    `/week — تقویم این هفته`,
    `/prices — قیمت لحظه‌ای بازار`,
    `/alerts — هشدار رسیدن به قیمت دلخواه`,
    `/session — تنظیم سشن معاملاتی`,
    `/settings — تنظیمات ربات`,
  ].join("\n");

  return {
    text,
    keyboard: [
      [
        { text: "🔙 بازگشت به تنظیمات", callback_data: "menu:settings", style: "primary" },
        { text: "🏠 داشبورد اصلی", callback_data: "menu:dashboard", style: "success" },
      ],
    ],
  };
}

export function formatDailySummaryBlocks(
  user: BotUser,
  events: EconomicEvent[],
  targetDate: Date,
): string[] {
  const sorted = sortEvents(events);
  const header = [
    `☀️✨ <b>سلام تریدر عزیز! گزارش اخبار امروز آماده است</b> ✨☀️`,
    ``,
    `🗓 ${formatJalaliAndGregorian(targetDate, user.timezone)}`,
    `⏰ ساعت گزارش: <b>${user.daily_time}</b>  •  🌐 <code>${escapeHtml(user.timezone)}</code>`,
    `〰️〰️〰️〰️〰️〰️〰️〰️〰️〰️`,
  ].join("\n");

  if (sorted.length === 0) {
    return [
      `${header}\n\n🌿✨ امروز خبری مطابق فیلتر شما در تقویم اقتصادی ثبت نشده است. روز آرامی داشته باشید!`,
    ];
  }

  return [
    header,
    ...sorted.map((ev) => `${formatSingleEventBlock(ev, user.timezone)}\n┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄`),
    `📊✨ مجموع اخبار امروز شما: <b>${sorted.length}</b> خبر`,
  ];
}

export function formatPreNewsReminderMessage(
  ev: EconomicEvent,
  user: BotUser,
): { text: string; keyboard: InlineButton[][] } {
  const imp = IMPACT_META[ev.impact] ?? IMPACT_META.High;
  const flag = CURRENCY_FLAGS[ev.currency] ?? "🏳️";
  const currFa = CURRENCY_NAMES_FA[ev.currency] ?? ev.currency;
  const localTime = formatEventTimeLocal(ev, user.timezone);

  const lines = [
    `🚨⚡ <b>هشدار خبر اقتصادی!</b> ⚡🚨`,
    `⏳ فقط <b>${user.reminder_minutes} دقیقه</b> تا انتشار خبر مانده است!`,
    `〰️〰️〰️〰️〰️〰️〰️〰️〰️〰️`,
    ``,
    `${imp.badge} <b>خبر ${imp.fa}</b>`,
    ``,
    `${flag} <b>${escapeHtml(currFa)} (${escapeHtml(ev.currency)})</b>`,
    `🕒 ساعت انتشار: <b>${localTime}</b>`,
    `📌 موضوع: <b>${escapeHtml(ev.title)}</b>`,
  ];

  if (ev.forecast || ev.previous) lines.push(``);
  if (ev.forecast) {
    lines.push(`🎯 پیش‌بینی کارشناسان: <code>${escapeHtml(ev.forecast)}</code>`);
  }
  if (ev.previous) {
    lines.push(`⏪ عدد دوره قبل: <code>${escapeHtml(ev.previous)}</code>`);
  }

  // No settings buttons inside news notifications
  return {
    text: lines.join("\n"),
    keyboard: [
      [
        { text: "📅 اخبار امروز", callback_data: "cal:today:0", style: "primary" },
        { text: "🗓 تقویم این هفته", callback_data: "cal:week:0", style: "success" },
      ],
      [
        { text: "🏠 داشبورد اصلی", callback_data: "menu:dashboard", style: "primary" },
      ],
    ],
  };
}

export function renderSessionMenu(user: BotUser): RenderedView {
  const daysSet = new Set(user.session_days);
  const daysText = WEEKDAY_NAMES_FA
    .filter((d) => daysSet.has(d.dow))
    .map((d) => d.label)
    .join("، ") || "هیچ روزی انتخاب نشده ⚠️";

  const preStartText = user.session_pre_start_min === 0
    ? "دقیقاً لحظه شروع"
    : `${user.session_pre_start_min} دقیقه قبل از شروع`;
  const preEndText = user.session_pre_end_min === 0
    ? "دقیقاً لحظه پایان"
    : `${user.session_pre_end_min} دقیقه قبل از پایان`;

  const text = [
    `🕒 <b>تنظیمات سشن معاملاتی من</b>`,
    ``,
    `بازه ساعت ترید خودتان را مشخص کنید تا ربات قبل از شروع و پایان سشن به شما پیام یادآوری بدهد ✨`,
    ``,
    `• وضعیت: ${user.session_enabled ? "🟢 <b>فعال</b>" : "🔴 <b>غیرفعال</b>"}`,
    `• 🏷 نام سشن: <b>${escapeHtml(user.session_name)}</b>`,
    `• ⏰ تایم معامله: از <b>${user.session_start}</b> تا <b>${user.session_end}</b> (<code>${escapeHtml(user.timezone)}</code>)`,
    `• 🔔 هشدار شروع: <b>${preStartText}</b>`,
    `• 🏁 هشدار پایان: <b>${preEndText}</b>`,
    `• 📅 روزهای فعال: ${daysText}`,
  ].join("\n");

  const keyboard: InlineButton[][] = [
    [
      {
        text: user.session_enabled ? "🟢 سشن فعال (کلیک برای خاموش)" : "🔴 سشن غیرفعال (کلیک برای روشن)",
        callback_data: "sess:toggle",
        style: user.session_enabled ? "success" : "danger",
      },
    ],
    [
      { text: `🟢 شروع: ${user.session_start}`, callback_data: "sess:ask_start", style: "primary" },
      { text: `🔴 پایان: ${user.session_end}`, callback_data: "sess:ask_end", style: "primary" },
    ],
    [
      { text: `🔔 قبل شروع (${user.session_pre_start_min}د)`, callback_data: "menu:sess_pre_start", style: "primary" },
      { text: `🏁 قبل پایان (${user.session_pre_end_min}د)`, callback_data: "menu:sess_pre_end", style: "primary" },
    ],
    [
      { text: "📅 روزهای فعال هفته", callback_data: "menu:sess_days", style: "primary" },
      { text: "🏷 تغییر نام سشن", callback_data: "sess:ask_name", style: "primary" },
    ],
    [
      { text: SESSION_PRESETS[0].name, callback_data: `sess:preset:${SESSION_PRESETS[0].id}`, style: "success" },
      { text: SESSION_PRESETS[1].name, callback_data: `sess:preset:${SESSION_PRESETS[1].id}`, style: "success" },
    ],
    [
      { text: SESSION_PRESETS[2].name, callback_data: `sess:preset:${SESSION_PRESETS[2].id}`, style: "success" },
      { text: SESSION_PRESETS[3].name, callback_data: `sess:preset:${SESSION_PRESETS[3].id}`, style: "success" },
    ],
    [
      { text: "🔙 بازگشت به تنظیمات", callback_data: "menu:settings", style: "primary" },
      { text: "🏠 داشبورد", callback_data: "menu:dashboard", style: "primary" },
    ],
  ];

  return { text, keyboard };
}

export function renderSessionNotifyMenu(
  user: BotUser,
  kind: "start" | "end",
): RenderedView {
  const current = kind === "start" ? user.session_pre_start_min : user.session_pre_end_min;
  const title = kind === "start"
    ? "🔔 <b>زمان هشدار قبل از شروع سشن</b>"
    : "🏁 <b>زمان هشدار قبل از پایان سشن</b>";
  const desc = kind === "start"
    ? "چند دقیقه قبل از شروع سشن معاملاتی به شما پیام بدهم؟"
    : "چند دقیقه قبل از پایان سشن معاملاتی به شما پیام بدهم؟";

  const text = [
    title,
    ``,
    desc,
    `• مقدار فعلی: <b>${current === 0 ? "دقیقاً لحظه شروع/پایان (۰ دقیقه)" : `${current} دقیقه قبل`}</b>`,
  ].join("\n");

  const presets = [0, 5, 10, 15, 30, 60];
  const prefix = kind === "start" ? "sess:set_pre_start:" : "sess:set_pre_end:";
  const keyboard: InlineButton[][] = [
    presets.slice(0, 3).map((m) => ({
      text: current === m ? `✅ ${m === 0 ? "لحظه دقیق" : `${m} دقیقه`}` : `${m === 0 ? "⏱ لحظه دقیق" : `⏱ ${m} دقیقه`}`,
      callback_data: `${prefix}${m}`,
      style: current === m ? "success" : "primary",
    })),
    presets.slice(3, 6).map((m) => ({
      text: current === m ? `✅ ${m} دقیقه` : `⏱ ${m} دقیقه`,
      callback_data: `${prefix}${m}`,
      style: current === m ? "success" : "primary",
    })),
    [
      {
        text: "✏️ ورود دقیقه دلخواه (۰ تا ۲۴۰)",
        callback_data: kind === "start" ? "sess:ask_pre_start" : "sess:ask_pre_end",
        style: "primary",
      },
    ],
    [
      { text: "🔙 بازگشت به سشن معاملاتی", callback_data: "menu:session", style: "primary" },
    ],
  ];

  return { text, keyboard };
}

export function renderSessionDaysMenu(user: BotUser): RenderedView {
  const set = new Set(user.session_days);
  const text = [
    `📅 <b>روزهای فعال سشن معاملاتی</b>`,
    ``,
    `روزهایی که دکمه آن‌ها <b>سبز (✅)</b> است، هشدار سشن برایتان ارسال می‌شود:`,
  ].join("\n");

  const keyboard: InlineButton[][] = [];
  for (let i = 0; i < WEEKDAY_NAMES_FA.length; i += 3) {
    keyboard.push(
      WEEKDAY_NAMES_FA.slice(i, i + 3).map((d) => {
        const on = set.has(d.dow);
        return {
          text: `${on ? "✅" : "✖️"} ${d.label}`,
          callback_data: `sess:day:${d.dow}`,
          style: on ? "success" : "danger",
        };
      }),
    );
  }
  keyboard.push([
    { text: "📊 دوشنبه تا جمعه (فارکس)", callback_data: "sess:days_fx", style: "success" },
    { text: "🌐 همه روزهای هفته", callback_data: "sess:days_all", style: "primary" },
  ]);
  keyboard.push([
    { text: "🔙 بازگشت به سشن معاملاتی", callback_data: "menu:session", style: "primary" },
  ]);

  return { text, keyboard };
}

export function formatSessionAlertMessage(
  user: BotUser,
  kind: "start" | "end",
): { text: string; keyboard: InlineButton[][] } {
  const isStart = kind === "start";
  const mins = isStart ? user.session_pre_start_min : user.session_pre_end_min;
  const header = isStart
    ? `🟢🚀 <b>یادآور شروع سشن معاملاتی!</b> 🚀🟢`
    : `🏁🔔 <b>یادآور پایان سشن معاملاتی!</b> 🔔🏁`;
  const timing = mins === 0
    ? isStart
      ? `✨ الان دقیقاً زمان <b>شروع سشن معاملاتی شما</b> است!`
      : `✨ الان دقیقاً زمان <b>پایان سشن معاملاتی شما</b> است!`
    : isStart
    ? `⏳ فقط <b>${mins} دقیقه دیگر</b> سشن معاملاتی شما شروع می‌شود!`
    : `⏳ فقط <b>${mins} دقیقه دیگر</b> سشن معاملاتی شما به پایان می‌رسد!`;

  const tip = isStart
    ? `💡 <i>آماده‌سازی چارت، بررسی اخبار امروز و چک‌لیست ورود فراموش نشود!</i>`
    : `💡 <i>زمان بررسی معاملات باز، ریسک‌فری و بستن ژورنال معاملاتی است!</i>`;

  const text = [
    header,
    timing,
    `〰️〰️〰️〰️〰️〰️〰️〰️〰️〰️`,
    ``,
    `🏷 <b>نام سشن:</b> ${escapeHtml(user.session_name)}`,
    `⏰ <b>بازه معامله:</b> <b>${user.session_start}</b> تا <b>${user.session_end}</b>`,
    `🌐 <b>منطقه زمانی:</b> <code>${escapeHtml(user.timezone)}</code>`,
    ``,
    tip,
  ].join("\n");

  return {
    text,
    keyboard: [
      [
        { text: "📅 اخبار امروز", callback_data: "cal:today:0", style: "primary" },
        { text: "🏠 داشبورد اصلی", callback_data: "menu:dashboard", style: "success" },
      ],
    ],
  };
}

function toFaDigits(input: string): string {
  const fa = "۰۱۲۳۴۵۶۷۸۹";
  return input.replace(/\d/g, (d) => fa[Number(d)]);
}

function heartPctEn(pct: number | null | undefined): { heart: string; pctText: string } {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return { heart: "🤍", pctText: "" };
  }
  const absStr = Math.abs(pct).toFixed(2);
  if (pct > 0) return { heart: "💚", pctText: ` <i>(\u200E↑${absStr}%)</i>` };
  if (pct < 0) return { heart: "❤️", pctText: ` <i>(\u200E↓${absStr}%)</i>` };
  return { heart: "🤍", pctText: ` <i>(0.00%)</i>` };
}

function heartPctFa(pct: number | null | undefined): { heart: string; pctText: string } {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return { heart: "🤍", pctText: "" };
  }
  const absFa = toFaDigits(Math.abs(pct).toFixed(2));
  if (pct > 0) return { heart: "💚", pctText: ` <i>(\u200E↑${absFa}٪\u200F)</i>` };
  if (pct < 0) return { heart: "❤️", pctText: ` <i>(\u200E↓${absFa}٪\u200F)</i>` };
  return { heart: "🤍", pctText: ` <i>(${toFaDigits("0.00")}٪)</i>` };
}

function fmtBotUsdEn(price: number, decimals: number): string {
  if (price >= 100) return `$${Math.round(price).toLocaleString("en-US")}`;
  if (price >= 1) return `$${price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: Math.max(2, decimals) })}`;
  if (price >= 0.01) return `$${price.toFixed(Math.max(3, decimals))}`;
  return `$${price.toFixed(Math.max(4, decimals))}`;
}

function fmtBotDollarFa(price: number): string {
  const num = price >= 100
    ? Math.round(price).toLocaleString("en-US")
    : price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${toFaDigits(num)} دلار`;
}

function fmtBotTomanFa(rialPrice: number): string {
  let toman = rialPrice / 10;
  if (toman >= 100_000_000) {
    toman = Math.round(toman / 100_000) * 100_000;
  }
  const num = toman >= 10 ? Math.round(toman).toLocaleString("en-US") : toman.toFixed(1);
  return `${toFaDigits(num)} تومان`;
}

const SHORT_TOMAN_NAMES: Record<string, string> = {
  "NB:usdt-rls": "تتر",
  "NB:btc-rls": "بیت‌کوین",
  "NB:eth-rls": "اتریوم",
  "NB:paxg-rls": "پکس‌گلد",
  "NB:sol-rls": "سولانا",
  "NB:bnb-rls": "بایننس‌کوین",
  "NB:trx-rls": "ترون",
  "NB:xrp-rls": "ریپل",
  "NB:doge-rls": "دوج‌کوین",
  "NB:ada-rls": "کاردانو",
  "NB:1k_shib-rls": "شیبا",
  "NB:s-rls": "سونیک",
  "NB:gram-rls": "گرام",
  "NB:not-rls": "نات‌کوین",
  "NB:dogs-rls": "داگز",
  "NB:x-rls": "ایکس‌امپایر",
  "TG:geram18": "طلای ۱۸ عیار",
  "TG:geram24": "طلای ۲۴ عیار",
  "TG:gold_melted_transfer": "طلای آبشده نقدی",
  "TG:mesghal": "مثقال طلا",
  "TG:sekee": "سکه امامی",
  "TG:sekeb": "سکه بهار آزادی",
  "TG:nim": "نیم‌سکه",
  "TG:rob": "ربع‌سکه",
  "TG:gerami": "سکه گرمی",
  "TG:price_dollar_rl": "دلار آزاد",
  "TG:price_eur": "یورو آزاد",
  "TG:price_aed": "درهم امارات",
  "TG:price_gbp": "پوند انگلیس",
  "TG:oil_brent": "نفت برنت",
};

export function renderLivePricesView(
  user: BotUser,
  quotes: MarketQuote[],
  _isScheduled = false,
): RenderedView {
  const now = new Date();
  const localNow = getLocalParts(now, user.timezone);
  const jalaliDate = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    timeZone: user.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const stamp = `${jalaliDate} – ${toFaDigits(localNow.timeStr)}`;

  const byId = new Map(quotes.map((q) => [q.id, q]));
  const lines: string[] = [];

  if (quotes.length === 0) {
    lines.push("⚠️ در حال حاضر نمادی انتخاب نشده یا دریافت قیمت موقتاً در دسترس نیست.");
  } else {
    // 1. Key Market Spotlight (same order/feel as @TimePrice7 channel)
    const spotDefs: Array<{ id: string; label: string; isUsd: boolean }> = [
      { id: "BINANCE:BTCUSDT", label: "بیت‌کوین", isUsd: true },
      { id: "OANDA:XAUUSD", label: "انس طلا", isUsd: true },
      { id: "TG:oil_brent", label: "نفت برنت", isUsd: true },
      { id: "TG:price_dollar_rl", label: "دلار آزاد", isUsd: false },
    ];
    const spotRows: string[] = [];
    for (const s of spotDefs) {
      const q = byId.get(s.id);
      if (!q) continue;
      const { heart } = heartPctFa(q.changePct);
      const val = s.isUsd ? fmtBotUsdEn(q.price, q.decimals) : fmtBotTomanFa(q.price);
      const disp = s.isUsd ? `${toFaDigits(val.replace(/^\$/, ""))} دلار` : val;
      spotRows.push(`\u200F${heart} ${s.label}: <b>${disp}</b>`);
    }
    if (spotRows.length > 0) {
      lines.push(...spotRows, ``);
    }

    // 2. USD / USDT Crypto
    const usdCryptos = quotes.filter((q) => q.category === "crypto_usdt");
    if (usdCryptos.length > 0) {
      for (const q of usdCryptos) {
        const { heart, pctText } = heartPctEn(q.changePct);
        lines.push(`${heart} ${escapeHtml(q.symbol)}: <b>${fmtBotUsdEn(q.price, q.decimals)}</b>${pctText}`);
      }
      lines.push(``);
    }

    // 3. Forex & US Stocks (if user selected any)
    const fxAndStocks = quotes.filter(
      (q) => (q.category === "forex" && q.id !== "OANDA:XAUUSD") || q.category === "stocks",
    );
    if (fxAndStocks.length > 0) {
      for (const q of fxAndStocks) {
        const { heart, pctText } = heartPctEn(q.changePct);
        const val = q.unit === "$"
          ? fmtBotUsdEn(q.price, q.decimals)
          : q.price.toLocaleString("en-US", {
            minimumFractionDigits: Math.min(q.decimals, 2),
            maximumFractionDigits: q.decimals,
          });
        lines.push(`${heart} ${escapeHtml(q.symbol)}: <b>${val}</b>${pctText}`);
      }
      lines.push(``);
    }

    // 4. Toman Crypto (Nobitex)
    const tomanCryptos = quotes.filter((q) => q.category === "nobitex_irr");
    if (tomanCryptos.length > 0) {
      for (const q of tomanCryptos) {
        const { heart, pctText } = heartPctFa(q.changePct);
        const label = SHORT_TOMAN_NAMES[q.id] ?? q.nameFa;
        lines.push(`\u200F${heart} ${escapeHtml(label)}: <b>${fmtBotTomanFa(q.price)}</b>${pctText}`);
      }
    }

    // 5. Iran FX (EUR/AED/GBP) if selected
    const tgjuFx = quotes.filter((q) =>
      q.id === "TG:price_eur" || q.id === "TG:price_aed" || q.id === "TG:price_gbp"
    );
    if (tgjuFx.length > 0) {
      lines.push(``);
      for (const q of tgjuFx) {
        const { heart, pctText } = heartPctFa(q.changePct);
        const label = SHORT_TOMAN_NAMES[q.id] ?? q.nameFa;
        lines.push(`\u200F${heart} ${escapeHtml(label)}: <b>${fmtBotTomanFa(q.price)}</b>${pctText}`);
      }
    }

    // 6. Expandable Gold & Coins section (matching @TimePrice7 channel)
    const goldIds = new Set([
      "TG:geram18",
      "TG:geram24",
      "TG:gold_melted_transfer",
      "TG:mesghal",
      "OANDA:XAUUSD",
      "TG:sekee",
      "TG:sekeb",
      "TG:nim",
      "TG:rob",
      "TG:gerami",
    ]);
    const goldQuotes = quotes.filter((q) => goldIds.has(q.id));
    if (goldQuotes.length > 0) {
      const goldRows = goldQuotes.map((q) => {
        const { heart, pctText } = heartPctFa(q.changePct);
        const label = q.id === "OANDA:XAUUSD" ? "انس طلا" : (SHORT_TOMAN_NAMES[q.id] ?? q.nameFa);
        const val = q.unit === "$" ? fmtBotDollarFa(q.price) : fmtBotTomanFa(q.price);
        return `\u200F${heart} ${escapeHtml(label)}: <b>${val}</b>${pctText}`;
      });
      lines.push(``);
      lines.push(`<blockquote expandable>💛 <b>قیمت طلا و سکه (کلیک کنید)</b>\n\n${goldRows.join("\n")}</blockquote>`);
    }

    lines.push(``);
    lines.push(`\u200F⏱ ${stamp}`);
    lines.push(``);
    lines.push(`\u200F<b>🔗 کانال قیمت لحظه‌ای | طلا، ارز :</b>`);
    lines.push(`<blockquote>@TimePrice7</blockquote>`);
  }

  // Inline glass buttons inside the bot promote @TimePrice7 channel (alternating red/green)
  const promoStyle = (user.price_last_message_id ?? 0) % 2 === 0 ? "danger" : "success";
  const keyboard: InlineButton[][] = [
    [
      { text: "📢 عضویت در کانال قیمت لحظه‌ای", url: "https://t.me/TimePrice7", style: promoStyle },
    ],
    [
      { text: "🔄 بروزرسانی قیمت", callback_data: "prices:refresh", style: "primary" },
      { text: "🏠 داشبورد اصلی", callback_data: "menu:dashboard", style: "primary" },
    ],
  ];

  return { text: lines.join("\n").trim(), keyboard };
}

export function renderPriceSettingsMenu(user: BotUser): RenderedView {
  const modeLabel = user.price_notify_mode === "replace"
    ? "🔄 ارسال پیام جدید و حذف پیام قبلی (ضد شلوغی)"
    : "✏️ ویرایش مستقیم روی پیام قبلی (بدون پیام جدید)";

  const countByCat = (cat: MarketCategory) =>
    MARKET_CATALOG.filter((a) => a.category === cat && user.price_symbols.includes(a.id)).length;

  const text = [
    `💹 <b>تنظیمات گزارش خودکار قیمت بازار</b>`,
    ``,
    `• طلا، سکه، ارز آزاد و نفت از <b>بازار داخلی</b>`,
    `• فارکس، سهام و دیجیتال به تتر از <b>بازار جهانی</b>`,
    `• رمزارزهای ریالی از <b>بازار تومانی</b>`,
    ``,
    `• وضعیت ارسال خودکار: ${user.price_enabled ? "🟢 <b>فعال</b>" : "🔴 <b>غیرفعال</b>"}`,
    `• ⏱ زمان ارسال: <b>رأس هر ${user.price_interval_hours} ساعت</b> (مثلاً ۱۸:۰۰، ۱۹:۰۰، ...)`,
    `• 🧹 روش ضدشلوغی چت: <b>${modeLabel}</b>`,
    `• 📌 نمادهای انتخابی: <b>${user.price_symbols.length}</b> نماد`,
  ].join("\n");

  const keyboard: InlineButton[][] = [
    [
      {
        text: user.price_enabled ? "🟢 گزارش قیمت: فعال (کلیک برای خاموش)" : "🔴 گزارش قیمت: غیرفعال (کلیک برای روشن)",
        callback_data: "price:toggle",
        style: user.price_enabled ? "success" : "danger",
      },
    ],
    [
      {
        text: `⏱ بازه ارسال (رأس هر ${user.price_interval_hours} ساعت)`,
        callback_data: "menu:price_interval",
        style: "primary",
      },
      {
        text: user.price_notify_mode === "replace" ? "🔄 جایگزینی پیام" : "✏️ ویرایش پیام",
        callback_data: "price:toggle_mode",
        style: "primary",
      },
    ],
    [
      {
        text: `🥇 طلا، سکه و ارز ایران (${countByCat("tgju")})`,
        callback_data: "menu:price_cat:tgju",
        style: countByCat("tgju") > 0 ? "success" : "primary",
      },
    ],
    [
      {
        text: `💱 فارکس و نفت (${countByCat("forex")})`,
        callback_data: "menu:price_cat:forex",
        style: countByCat("forex") > 0 ? "success" : "primary",
      },
      {
        text: `📈 سهام آمریکا (${countByCat("stocks")})`,
        callback_data: "menu:price_cat:stocks",
        style: countByCat("stocks") > 0 ? "success" : "primary",
      },
    ],
    [
      {
        text: `🪙 دیجیتال تتر (${countByCat("crypto_usdt")})`,
        callback_data: "menu:price_cat:crypto_usdt",
        style: countByCat("crypto_usdt") > 0 ? "success" : "primary",
      },
      {
        text: `🇮🇷 رمزارز تومانی (${countByCat("nobitex_irr")})`,
        callback_data: "menu:price_cat:nobitex_irr",
        style: countByCat("nobitex_irr") > 0 ? "success" : "primary",
      },
    ],
    [
      { text: "⭐ نمادهای مهم", callback_data: "price:preset:popular", style: "primary" },
      { text: "✅ انتخاب همه", callback_data: "price:preset:all", style: "success" },
      { text: "🗑 هیچ‌کدام", callback_data: "price:preset:none", style: "danger" },
    ],
    [
      { text: "📤 ارسال قیمت‌ها همین الان", callback_data: "price:send_now", style: "success" },
      { text: "🎯 هشدار تارگت قیمت", callback_data: "menu:price_targets", style: "primary" },
    ],
    [
      { text: "🔙 بازگشت به تنظیمات", callback_data: "menu:settings", style: "primary" },
      { text: "🏠 داشبورد", callback_data: "menu:dashboard", style: "primary" },
    ],
  ];

  return { text, keyboard };
}

export function renderPriceIntervalMenu(user: BotUser): RenderedView {
  const text = [
    `⏱ <b>تنظیم بازه ارسال رأس ساعت قیمت‌ها</b>`,
    ``,
    `ربات دقیقاً <b>رأس ساعت (:۰۰)</b> هر چند ساعت یک‌بار قیمت‌ها را بفرستد؟`,
    `• بازه فعلی: <b>رأس هر ${user.price_interval_hours} ساعت</b>`,
  ].join("\n");

  const presets = [1, 2, 3, 4, 6, 12, 24];
  const keyboard: InlineButton[][] = [
    presets.slice(0, 4).map((h) => ({
      text: user.price_interval_hours === h ? `✅ ${h} ساعت` : `🕒 ${h} ساعت`,
      callback_data: `price:set_int:${h}`,
      style: user.price_interval_hours === h ? "success" : "primary",
    })),
    presets.slice(4).map((h) => ({
      text: user.price_interval_hours === h ? `✅ ${h} ساعت` : `🕒 ${h} ساعت`,
      callback_data: `price:set_int:${h}`,
      style: user.price_interval_hours === h ? "success" : "primary",
    })),
    [
      { text: "✏️ ورود ساعت دلخواه (۱ تا ۲۴)", callback_data: "price:ask_int", style: "primary" },
    ],
    [
      { text: "🔙 بازگشت به تنظیمات قیمت", callback_data: "menu:prices", style: "primary" },
    ],
  ];

  return { text, keyboard };
}

export function renderPriceCategoryMenu(
  user: BotUser,
  category: MarketCategory,
): RenderedView {
  const meta = CATEGORY_META[category];
  const assets = MARKET_CATALOG.filter((a) => a.category === category);
  const selected = new Set(user.price_symbols);

  const text = [
    `${meta.emoji} <b>انتخاب نمادهای ${meta.titleFa}</b>`,
    `<i>منبع قیمت: ${meta.sourceLabel}</i>`,
    ``,
    `روی هر نماد بزنید تا به لیست گزارش قیمت اضافه یا حذف شود:`,
  ].join("\n");

  const keyboard: InlineButton[][] = [];
  for (let i = 0; i < assets.length; i += 2) {
    keyboard.push(
      assets.slice(i, i + 2).map((a) => {
        const on = selected.has(a.id);
        return {
          text: `${on ? "✅" : "✖️"} ${a.emoji} ${a.symbol}`,
          callback_data: `ptog:${a.id}`,
          style: on ? "success" : "danger",
        };
      }),
    );
  }

  keyboard.push([
    { text: "✅ انتخاب همه این دسته", callback_data: `pcat_all:${category}`, style: "success" },
    { text: "🗑 حذف همه این دسته", callback_data: `pcat_none:${category}`, style: "danger" },
  ]);
  keyboard.push([
    { text: "🔙 بازگشت به تنظیمات قیمت", callback_data: "menu:prices", style: "primary" },
  ]);

  return { text, keyboard };
}

export function formatActualNewsAlertMessage(
  ev: EconomicEvent,
  user: BotUser,
): { text: string; keyboard: InlineButton[][] } {
  const imp = IMPACT_META[ev.impact] ?? IMPACT_META.High;
  const flag = CURRENCY_FLAGS[ev.currency] ?? "🏳️";
  const currFa = CURRENCY_NAMES_FA[ev.currency] ?? ev.currency;
  const localTime = formatEventTimeLocal(ev, user.timezone);

  const outcomeLine = ev.actual_better_worse === 1
    ? `🟢 <b>قوی‌تر از پیش‌بینی</b> (معمولاً مثبت برای <b>${escapeHtml(ev.currency)}</b> 📈)`
    : ev.actual_better_worse === -1
    ? `🔴 <b>ضعیف‌تر از پیش‌بینی</b> (معمولاً فشار نزولی روی <b>${escapeHtml(ev.currency)}</b> 📉)`
    : `⚪ <b>هم‌راستا / خنثی نسبت به پیش‌بینی</b>`;

  const lines = [
    `📢⚡ <b>نتیجه خبر اقتصادی منتشر شد!</b> ⚡📢`,
    `〰️〰️〰️〰️〰️〰️〰️〰️〰️〰️`,
    ``,
    `${imp.badge} <b>${escapeHtml(ev.title)}</b>`,
    `${flag} <b>${escapeHtml(currFa)} (${escapeHtml(ev.currency)})</b>  •  🕒 <b>${localTime}</b>`,
    ``,
    `📊 نتیجه واقعی (Actual): <b>${escapeHtml(ev.actual)}</b>`,
    outcomeLine,
  ];

  if (ev.forecast) {
    lines.push(`🎯 پیش‌بینی کارشناسان: <b>${escapeHtml(ev.forecast)}</b>`);
  }
  if (ev.previous) {
    lines.push(`⏪ عدد دوره قبل: <b>${escapeHtml(ev.previous)}</b>`);
  }
  if (ev.revision) {
    lines.push(`📝 اصلاح عدد قبلی: <i>${escapeHtml(ev.revision)}</i>`);
  }

  return {
    text: lines.join("\n"),
    keyboard: [
      [
        { text: "📅 اخبار امروز", callback_data: "cal:today:0", style: "primary" },
        { text: "🗓 تقویم این هفته", callback_data: "cal:week:0", style: "success" },
      ],
      [
        { text: "🏠 داشبورد اصلی", callback_data: "menu:dashboard", style: "primary" },
      ],
    ],
  };
}

export function formatAssetPriceDisplay(asset: MarketAsset, rawPrice: number): string {
  if (asset.unit === "ریال") {
    const toman = Math.round(rawPrice / 10).toLocaleString("en-US");
    return `${toman} تومان`;
  }
  const numStr = rawPrice.toLocaleString("en-US", {
    minimumFractionDigits: Math.min(asset.decimals, 2),
    maximumFractionDigits: asset.decimals,
  });
  return asset.unit === "$" ? `$${numStr}` : numStr;
}

export function renderPriceTargetsMenu(
  _user: BotUser,
  alerts: PriceTargetAlert[],
  quotesMap?: Map<string, MarketQuote>,
): RenderedView {
  const lines: string[] = [
    `🎯🔔 <b>مدیریت هشدار رسیدن به قیمت دلخواه</b>`,
    ``,
    `هر زمان قیمت یک ارز، طلا، سکه یا سهم به عدد مشخص‌شده برسد، ربات همان لحظه به شما پیام می‌دهد.`,
    ``,
  ];

  const keyboard: InlineButton[][] = [
    [{ text: "➕ ثبت هشدار قیمت جدید", callback_data: "ptarget:new", style: "success" }],
  ];

  if (alerts.length === 0) {
    lines.push(`📭 <i>در حال حاضر هیچ هشدار فعالی ثبت نکرده‌اید.</i>`);
  } else {
    lines.push(`📌 <b>هشدارهای فعال شما (${alerts.length}):</b>`);
    lines.push(``);
    for (const al of alerts) {
      const asset = ASSET_BY_ID.get(al.symbol_id);
      if (!asset) continue;
      const condIcon = al.condition === "above" ? "📈 عبور از" : "📉 افت به";
      const targetStr = formatAssetPriceDisplay(asset, Number(al.target_price));
      const curQ = quotesMap?.get(al.symbol_id);
      const curStr = curQ ? ` <i>(الان: ${escapeHtml(formatAssetPriceDisplay(asset, curQ.price))})</i>` : "";
      lines.push(`• ${asset.emoji} <b>${escapeHtml(asset.nameFa)}</b>`);
      lines.push(`  ${condIcon} <b>${escapeHtml(targetStr)}</b>${curStr}`);
      keyboard.push([
        {
          text: `🗑 حذف: ${asset.symbol} (${condIcon} ${targetStr})`,
          callback_data: `ptarget:del:${al.id}`,
          style: "danger",
        },
      ]);
    }
  }

  keyboard.push([
    { text: "💹 قیمت لحظه‌ای", callback_data: "prices:view", style: "primary" },
    { text: "🏠 داشبورد اصلی", callback_data: "menu:dashboard", style: "primary" },
  ]);

  return { text: lines.join("\n"), keyboard };
}

export function renderPriceTargetCategoryMenu(): RenderedView {
  const text = [
    `🎯 <b>مرحله ۱ از ۳ — انتخاب دسته بازار</b>`,
    ``,
    `برای کدام بازار می‌خواهید هشدار قیمت تنظیم کنید؟`,
  ].join("\n");

  const cats: MarketCategory[] = ["tgju", "forex", "stocks", "crypto_usdt", "nobitex_irr"];
  const keyboard: InlineButton[][] = cats.map((c) => {
    const m = CATEGORY_META[c];
    return [
      {
        text: `${m.emoji} ${m.titleFa}`,
        callback_data: `ptarget:cat:${c}`,
        style: "primary",
      },
    ];
  });
  keyboard.push([
    { text: "🔙 بازگشت به هشدارها", callback_data: "menu:price_targets", style: "danger" },
  ]);

  return { text, keyboard };
}

export function renderPriceTargetAssetMenu(category: MarketCategory): RenderedView {
  const meta = CATEGORY_META[category];
  const assets = MARKET_CATALOG.filter((a) => a.category === category);
  const text = [
    `${meta.emoji} <b>مرحله ۲ از ۳ — انتخاب نماد (${meta.titleFa})</b>`,
    ``,
    `نماد مورد نظر را انتخاب کنید:`,
  ].join("\n");

  const keyboard: InlineButton[][] = [];
  for (let i = 0; i < assets.length; i += 2) {
    keyboard.push(
      assets.slice(i, i + 2).map((a) => ({
        text: `${a.emoji} ${a.symbol}`,
        callback_data: `ptarget:sym:${a.id}`,
        style: "primary",
      })),
    );
  }
  keyboard.push([
    { text: "🔙 انتخاب دسته دیگر", callback_data: "ptarget:new", style: "danger" },
  ]);

  return { text, keyboard };
}

export function renderPriceTargetConditionMenu(
  asset: MarketAsset,
  currentQuote?: MarketQuote,
): RenderedView {
  const curText = currentQuote
    ? `💰 قیمت لحظه‌ای الان: <b>${escapeHtml(formatAssetPriceDisplay(asset, currentQuote.price))}</b>`
    : `<i>در حال دریافت قیمت لحظه‌ای...</i>`;
  const unitHint = asset.unit === "ریال" ? "تومان" : asset.unit === "$" ? "دلار" : "عدد شاخص";

  const text = [
    `${asset.emoji} <b>مرحله ۳ از ۳ — ${escapeHtml(asset.nameFa)} (${escapeHtml(asset.symbol)})</b>`,
    ``,
    curText,
    `📏 واحد ورود قیمت: <b>${unitHint}</b>`,
    ``,
    `چه زمانی به شما خبر بدهیم؟`,
  ].join("\n");

  return {
    text,
    keyboard: [
      [
        { text: "📈 وقتی بالاتر یا مساوی شد (سقف)", callback_data: "ptarget:cond:above", style: "success" },
      ],
      [
        { text: "📉 وقتی کمتر یا مساوی شد (کف)", callback_data: "ptarget:cond:below", style: "danger" },
      ],
      [
        { text: "🔙 تغییر نماد", callback_data: `ptarget:cat:${asset.category}`, style: "primary" },
      ],
    ],
  };
}

export function formatPriceTargetTriggeredMessage(
  alert: PriceTargetAlert,
  asset: MarketAsset,
  quote: MarketQuote,
): { text: string; keyboard: InlineButton[][] } {
  const condLabel = alert.condition === "above"
    ? "📈 عبور از سقف قیمت"
    : "📉 افت به کف قیمت";
  const targetStr = formatAssetPriceDisplay(asset, Number(alert.target_price));
  const curStr = formatAssetPriceDisplay(asset, quote.price);
  const chgLine = quote.changePct !== null
    ? `\n📊 تغییر ۲۴ ساعته: <b>${quote.changePct >= 0 ? `+${quote.changePct.toFixed(2)}%` : `${quote.changePct.toFixed(2)}%`}</b>`
    : "";

  const text = [
    `🎯🔔 <b>هشدار قیمت فعال شد!</b>`,
    `〰️〰️〰️〰️〰️〰️〰️〰️〰️〰️`,
    ``,
    `${asset.emoji} <b>${escapeHtml(asset.nameFa)} (${escapeHtml(asset.symbol)})</b>`,
    `📌 شرط شما: <b>${condLabel} ${escapeHtml(targetStr)}</b>`,
    `💵 قیمت لحظه‌ای فعلی: <b>${escapeHtml(curStr)}</b>${chgLine}`,
    ``,
    `✅ <i>این هشدار انجام شد؛ برای تارگت جدید می‌توانید دوباره تنظیم کنید.</i>`,
  ].join("\n");

  return {
    text,
    keyboard: [
      [
        { text: "🎯 ثبت هشدار جدید", callback_data: "menu:price_targets", style: "success" },
        { text: "💹 قیمت لحظه‌ای", callback_data: "prices:view", style: "primary" },
      ],
    ],
  };
}

export function renderAdminDashboardView(
  stats: AdminStats,
  channel: ChannelSchedule | null,
): RenderedView {
  const quietStatus = channel?.quiet_enabled
    ? `🔕 فعال (${escapeHtml(channel.quiet_start ?? "00:00")} تا ${escapeHtml(channel.quiet_end ?? "07:00")} • ${channel.quiet_scope === "all" ? "ربات و کانال" : "فقط کانال"})`
    : "🔔 غیرفعال (ارسال شبانه‌روزی)";
  const chLines = channel
    ? [
        `📡 <b>وضعیت کانال ${escapeHtml(channel.channel_id)}:</b>`,
        `• ارسال خودکار: ${channel.enabled ? "🟢 فعال" : "🔴 متوقف"}`,
        `• بازه ارسال: <b>هر ${channel.interval_minutes} دقیقه</b>`,
        `• حالت پیام‌ها: <b>${channel.replace_previous ? "🔄 حذف پیام قبلی و جایگزینی" : "📝 ارسال پیام جدید پشت‌سرهم"}</b>`,
        `• ساعات سکوت (عدم ارسال): <b>${quietStatus}</b>`,
        `• آخرین اسلات ارسال‌شده: <code>${escapeHtml(channel.last_sent_slot ?? "—")}</code>`,
      ]
    : [`📡 <b>کانال:</b> اطلاعاتی ثبت نشده`];

  const text = [
    `🛠👑 <b>پنل مدیریت ادمین</b>`,
    `〰️〰️〰️〰️〰️〰️〰️〰️〰️〰️`,
    ``,
    `📊 <b>آمار زنده ربات:</b>`,
    `• 👥 کل کاربران: <b>${stats.totalUsers}</b>  |  🟢 فعال: <b>${stats.activeUsers}</b>`,
    `• 💹 گزارش ساعتی قیمت فعال: <b>${stats.priceEnabledUsers}</b> نفر`,
    `• 📢 نتیجه خبر Actual فعال: <b>${stats.actualEnabledUsers}</b> نفر`,
    `• 🎯 هشدارهای تارگت قیمت باز: <b>${stats.activePriceTargets}</b> مورد`,
    ``,
    ...chLines,
  ].join("\n");

  const chEnabled = channel?.enabled ?? false;
  const chInterval = channel?.interval_minutes ?? 10;
  const chReplace = channel?.replace_previous ?? false;

  const keyboard: InlineButton[][] = [
    [
      {
        text: chEnabled ? "🟢 ارسال کانال: روشن (کلیک برای توقف)" : "🔴 ارسال کانال: متوقف (کلیک برای روشن)",
        callback_data: "admin:ch:toggle",
        style: chEnabled ? "success" : "danger",
      },
    ],
    [5, 10, 15, 30, 60].map((m) => ({
      text: chInterval === m ? `✅ ${m}m` : `${m}m`,
      callback_data: `admin:ch:int:${m}`,
      style: chInterval === m ? "success" : "primary",
    })),
    [
      {
        text: chReplace ? "🔄 حالت کانال: جایگزینی قبلی" : "📝 حالت کانال: ارسال جدید",
        callback_data: "admin:ch:mode",
        style: "primary",
      },
      {
        text: "⚡ ارسال فوری به کانال",
        callback_data: "admin:ch:send_now",
        style: "success",
      },
    ],
    [
      {
        text: "📝 ارسال پست دلخواه به کانال",
        callback_data: "admin:ch:ask_post",
        style: "primary",
      },
      {
        text: "📣 پیام همگانی به کاربران",
        callback_data: "admin:ask_broadcast",
        style: "danger",
      },
    ],
    [
      {
        text: `🔕 ساعات سکوت: ${channel?.quiet_enabled ? `${channel.quiet_start ?? "00:00"}-${channel.quiet_end ?? "07:00"}` : "خاموش"}`,
        callback_data: "admin:quiet",
        style: channel?.quiet_enabled ? "danger" : "primary",
      },
      {
        text: "📦 آپدیت فایل APK اپ",
        callback_data: "admin:ask_app_upload",
        style: "success",
      },
    ],
    [
      {
        text: "👥 لیست و پروفایل کاربران",
        callback_data: "admin:users:0",
        style: "primary",
      },
    ],
    [
      { text: "🔄 بروزرسانی آمار", callback_data: "admin:menu", style: "primary" },
      { text: "🏠 داشبورد اصلی", callback_data: "menu:dashboard", style: "primary" },
    ],
  ];

  return { text, keyboard };
}

export function renderAdminQuietView(channel: ChannelSchedule | null): RenderedView {
  const enabled = Boolean(channel?.quiet_enabled);
  const start = channel?.quiet_start ?? "00:00";
  const end = channel?.quiet_end ?? "07:00";
  const scope = channel?.quiet_scope === "all" ? "all" : "channel";
  const tz = channel?.timezone ?? "Asia/Tehran";

  const text = [
    `🔕 <b>تنظیم ساعات سکوت (عدم ارسال خودکار)</b>`,
    `〰️〰️〰️〰️〰️〰️〰️〰️〰️〰️`,
    ``,
    `• وضعیت فعلی: ${enabled ? "🟢 <b>فعال (در این بازه پیام ارسال نمی‌شود)</b>" : "🔴 <b>غیرفعال (ارسال ۲۴ ساعته)</b>"}`,
    `• 🕰 بازه سکوت: از <code>${escapeHtml(start)}</code> تا <code>${escapeHtml(end)}</code> (ساعت ${escapeHtml(tz)})`,
    `• 🎯 محدوده اثر: <b>${scope === "all" ? "🤖📢 کل ربات + کانال" : "📢 فقط ارسال خودکار کانال"}</b>`,
    ``,
    `💡 می‌توانید بازه شبانه (مثلاً <code>23:30-07:00</code>) یا روزانه (مثلاً <code>13:00-15:00</code>) ثبت کنید. در طول ساعات سکوت، ربات خودکار پیامی نمی‌فرستد تا شلوغی ایجاد نشود.`,
  ].join("\n");

  const keyboard: InlineButton[][] = [
    [
      {
        text: enabled ? "🟢 ساعات سکوت: روشن (کلیک برای خاموش)" : "🔴 ساعات سکوت: خاموش (کلیک برای روشن)",
        callback_data: "admin:quiet:toggle",
        style: enabled ? "danger" : "success",
      },
    ],
    [
      {
        text: scope === "channel" ? "✅ فقط کانال" : "📢 فقط کانال",
        callback_data: "admin:quiet:scope:channel",
        style: scope === "channel" ? "success" : "primary",
      },
      {
        text: scope === "all" ? "✅ کل ربات + کانال" : "🤖📢 کل ربات + کانال",
        callback_data: "admin:quiet:scope:all",
        style: scope === "all" ? "success" : "primary",
      },
    ],
    [
      { text: "🌙 00:00-07:00", callback_data: "admin:quiet:preset:00:00-07:00", style: "primary" },
      { text: "🦉 23:00-08:00", callback_data: "admin:quiet:preset:23:00-08:00", style: "primary" },
      { text: "😴 01:00-06:00", callback_data: "admin:quiet:preset:01:00-06:00", style: "primary" },
    ],
    [
      { text: "✏️ تنظیم ساعت دلخواه (HH:MM-HH:MM)", callback_data: "admin:quiet:ask", style: "success" },
    ],
    [
      { text: "🔙 بازگشت به پنل ادمین", callback_data: "admin:menu", style: "primary" },
    ],
  ];

  return { text, keyboard };
}

function safeUnicodeSlice(text: string, maxChars: number): string {
  const codePoints = Array.from(text).filter((ch) => {
    const cp = ch.codePointAt(0) ?? 0;
    return cp < 0xD800 || cp > 0xDFFF;
  });
  return codePoints.slice(0, maxChars).join("").trim();
}

export function renderAdminUsersListView(
  users: BotUser[],
  page: number,
  total: number,
  perPage = 8,
): RenderedView {
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const lines: string[] = [
    `👥 <b>لیست کاربران ربات (${total} کاربر تلگرام)</b>`,
    `📄 صفحه ${safePage + 1} از ${totalPages}`,
    ``,
    ...users.map((u, idx) => {
      const num = safePage * perPage + idx + 1;
      const statusIco = u.is_active ? "🟢" : "🔴";
      const safeName = safeUnicodeSlice(u.first_name || "کاربر", 28) || "کاربر";
      const linkName = `<a href="tg://user?id=${u.chat_id}">${escapeHtml(safeName)}</a>`;
      const unamePart = u.username ? ` • @${escapeHtml(u.username)}` : "";
      return `${num}. ${statusIco} ${linkName}${unamePart}`;
    }),
    ``,
    `👇 برای دیدن عکس پروفایل، بیو و جزئیات، روی اسم هر کاربر بزنید یا دکمه‌اش را لمس کنید:`,
  ];

  const keyboard: InlineButton[][] = [];
  for (const u of users) {
    const statusIco = u.is_active ? "🟢" : "🔴";
    const fullName = safeUnicodeSlice(u.first_name || "کاربر", 18) || "کاربر";
    const uname = u.username ? ` (@${safeUnicodeSlice(u.username, 20)})` : ` (${u.chat_id})`;
    keyboard.push([
      {
        text: `${statusIco} ${fullName}${uname}`,
        callback_data: `admin:user:${u.chat_id}`,
        style: "primary",
      },
    ]);
  }

  const navRow: InlineButton[] = [];
  if (safePage > 0) {
    navRow.push({ text: "◀️ قبلی", callback_data: `admin:users:${safePage - 1}`, style: "primary" });
  }
  if (safePage < totalPages - 1) {
    navRow.push({ text: "بعدی ▶️", callback_data: `admin:users:${safePage + 1}`, style: "primary" });
  }
  if (navRow.length > 0) keyboard.push(navRow);

  keyboard.push([{ text: "🔙 بازگشت به پنل ادمین", callback_data: "admin:menu", style: "success" }]);
  return { text: lines.join("\n"), keyboard };
}

export function renderAppHubView(
  user: BotUser,
  release: AppRelease | null,
  activeCode?: { code: string; expires_at: string } | null,
): RenderedView {
  const ver = release?.version_name || "1.0.0";
  const hasApk = Boolean(release?.apk_file_id || release?.apk_url);
  const lines: string[] = [
    `📱 <b>اپلیکیشن اندروید Time Price</b>`,
    `📦 نسخه فعلی: <b>${escapeHtml(ver)}</b> ${hasApk ? "🟢 (آماده دانلود)" : "⏳ (در حال آماده‌سازی)"}`,
    ``,
    `✨ <b>امکانات اپلیکیشن:</b>`,
    `• قیمت لحظه‌ای طلا، سکه، دلار، کریپتو، فارکس و سهام + لیست کاستوم`,
    `• ماشین‌حساب حرفه‌ای تبدیل طلا، ارز و سبد دارایی`,
    `• تقویم اقتصادی، سشن معاملاتی و هشدار تارگت قیمت`,
    ``,
  ];

  if (activeCode) {
    lines.push(`🔑 <b>کد اتصال یک‌بارمصرف شما (معتبر ۱۵ دقیقه):</b>`);
    lines.push(`<blockquote><code>${escapeHtml(activeCode.code)}</code></blockquote>`);
    lines.push(`👆 روی کد بزنید تا کپی شود؛ سپس داخل تب <b>همگام‌سازی / تنظیمات اپ</b> واردش کنید تا اکانت ربات (<code>${user.chat_id}</code>) و اپ یکی شوند.`);
  } else {
    lines.push(`🔗 <b>همگام‌سازی ربات و اپلیکیشن:</b>`);
    lines.push(`اگر می‌خواهید لیست قیمت‌های کاستوم، سشن معاملاتی و هشدارهای شما بین ربات و اپ اندروید یکسان شود، دکمه <b>«🔑 دریافت کد اتصال»</b> را بزنید و کد را داخل اپ وارد کنید.`);
  }

  const keyboard: InlineButton[][] = [
    [
      {
        text: activeCode ? "🔄 ساخت کد اتصال جدید" : "🔑 دریافت کد اتصال یک‌بارمصرف",
        callback_data: "app:new_code",
        style: "success",
      },
    ],
    [
      {
        text: "📲 دانلود فایل نصبی اندروید (APK)",
        callback_data: "app:download_apk",
        style: "primary",
      },
      {
        text: "📖 آموزش نصب و اتصال کد",
        callback_data: "app:guide",
        style: "primary",
      },
    ],
    [
      { text: "🏠 داشبورد اصلی", callback_data: "menu:dashboard", style: "primary" },
    ],
  ];

  return { text: lines.join("\n"), keyboard };
}

export function renderAppInstallGuideView(release: AppRelease | null): RenderedView {
  const ver = release?.version_name || "1.0.4";
  const text = [
    `📖 <b>آموزش مرحله‌به‌مرحله نصب و اتصال اپلیکیشن Time Price</b>`,
    `〰️〰️〰️〰️〰️〰️〰️〰️〰️〰️`,
    ``,
    `1️⃣ <b>مرحله اول: دانلود و نصب فایل APK</b>`,
    `• دکمه <b>«📲 دانلود فایل نصبی اندروید»</b> در پایین را بزنید تا فایل نسخه <b>${escapeHtml(ver)}</b> برایتان ارسال شود.`,
    `• روی فایل دانلودشده بزنید و <b>Install</b> را انتخاب کنید.`,
    `• <i>نکته:</i> اگر گوشی اجازه نصب از تلگرام خواست، در پنجره بازشده گزینه <b>Settings ← Allow from this source</b> را روشن کنید و برگردید. در صورت نمایش هشدار معمولی اپ‌های خارج از فروشگاه، <b>Install anyway</b> را بزنید.`,
    ``,
    `2️⃣ <b>مرحله دوم: گرفتن کد اتصال از ربات</b>`,
    `• وارد بخش <b>/app</b> همین ربات شوید و دکمه سبز <b>«🔑 دریافت کد اتصال یک‌بارمصرف»</b> را بزنید.`,
    `• یک کد ۸ کاراکتری مثل <code>TP4829AB</code> به شما داده می‌شود (با لمس کد، مستقیم کپی می‌شود و تا ۱۵ دقیقه معتبر است).`,
    ``,
    `3️⃣ <b>مرحله سوم: وارد کردن کد داخل اپلیکیشن</b>`,
    `• اپلیکیشن <b>Time Price</b> را روی گوشی باز کنید.`,
    `• از منوی پایین وارد تب <b>«⚙️ تنظیمات»</b> شوید.`,
    `• در بخش بالای صفحه (<b>همگام‌سازی یکپارچه با ربات</b>)، کد کپی‌شده را داخل کادر <b>«🔑 کد اتصال ربات»</b> وارد کرده و دکمه <b>«🔗 اتصال و همگام‌سازی»</b> را بزنید.`,
    ``,
    `4️⃣ <b>مرحله چهارم: انتخاب محل دریافت پیام و هشدارها</b>`,
    `• پس از اتصال، داخل همین تب تنظیمات اپ می‌توانید مشخص کنید هشدارهای قیمت، سشن و اخبار مهم فقط از طریق <b>خود اپلیکیشن</b>، فقط از <b>ربات تلگرام</b> یا <b>هر دو</b> برایتان ارسال شود ✅`,
  ].join("\n");

  const keyboard: InlineButton[][] = [
    [
      { text: "📲 دریافت فایل نصبی (APK)", callback_data: "app:download_apk", style: "success" },
      { text: "🔑 دریافت کد اتصال", callback_data: "app:new_code", style: "primary" },
    ],
    [
      { text: "🔙 بازگشت به بخش اپلیکیشن", callback_data: "menu:app", style: "primary" },
      { text: "🏠 داشبورد اصلی", callback_data: "menu:dashboard", style: "primary" },
    ],
  ];

  return { text, keyboard };
}
