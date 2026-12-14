import {
  buildUserMiniAppUrl,
  signMiniAppToken,
} from "../_shared/auth.ts";
import {
  createAppLinkCode,
  createPriceTargetAlert,
  deletePriceTargetAlert,
  ensureRangeSynced,
  getActiveUsers,
  getAdminStats,
  getBotUserByChatId,
  getChannelSchedule,
  getLatestAppRelease,
  getOrCreateUser,
  getPriceTargetAlerts,
  listTelegramUsers,
  getSyncState,
  queryEventsInRange,
  syncCalendarIfNeeded,
  updateChannelSchedule,
  updateUser,
  upsertAppRelease,
} from "../_shared/db.ts";
import {
  answerCallbackQuery,
  approveChatJoinRequest,
  deleteMessage,
  editMessageText,
  escapeHtml,
  getChatInfo,
  getUserProfilePhotoFileId,
  isChannelMember,
  sendDocument,
  sendLongMessage,
  sendMessage,
  sendPersistentWebAppBar,
  sendPhoto,
} from "../_shared/telegram.ts";
import { buildTimePriceChannelPost } from "../_shared/channel_post.ts";
import { handleInlineQuery } from "../_shared/inline.ts";
import {
  addCalendarDays,
  convertWindowToUserTz,
  getLocalDayRangeUtc,
  getLocalParts,
  normalizeDigits,
  normalizeTimezoneInput,
  parseDateRangeInput,
  parseReminderMinutes,
  parseSessionNotifyMinutes,
  parseTimeInputHHMM,
} from "../_shared/timezone.ts";
import {
  ASSET_BY_ID,
  fetchMarketQuotesCached as fetchMarketQuotes,
  MARKET_CATALOG,
  MarketCategory,
  MarketQuote,
  POPULAR_PRICE_SYMBOLS,
} from "../_shared/prices.ts";
import { dispatchUserPriceMessage } from "../_shared/price_dispatch.ts";
import {
  ALL_CURRENCIES,
  ALL_IMPACTS,
  BotUser,
  CalendarMode,
  EconomicEvent,
  ImpactLevel,
  MAJOR_CURRENCIES,
  SESSION_PRESETS,
} from "../_shared/types.ts";
import {
  formatAssetPriceDisplay,
  formatDailySummaryBlocks,
  isAdminChat,
  renderAdminDashboardView,
  renderAdminQuietView,
  renderAdminUsersListView,
  renderAppHubView,
  renderAppInstallGuideView,
  renderCalendarPage,
  renderCurrencyMenu,
  renderDailySettingsMenu,
  renderDashboard,
  renderHelpView,
  renderImpactMenu,
  renderLivePricesView,
  renderNewsHubMenu,
  renderPriceCategoryMenu,
  renderPriceIntervalMenu,
  renderPriceSettingsMenu,
  renderPriceTargetAssetMenu,
  renderPriceTargetCategoryMenu,
  renderPriceTargetConditionMenu,
  renderPriceTargetsMenu,
  renderRangeMenu,
  renderReminderSettingsMenu,
  renderSessionDaysMenu,
  renderSessionMenu,
  renderSessionNotifyMenu,
  renderSettingsMenu,
  renderTimezoneMenu,
  sortEvents,
} from "../_shared/ui.ts";

function getLocalWeekday(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay(); // 0=Sun..6=Sat
}

async function loadDashboardData(user: BotUser): Promise<{
  todayEvents: EconomicEvent[];
  nextEvent: EconomicEvent | null;
}> {
  const now = new Date();
  const todayStr = getLocalParts(now, user.timezone).dateStr;
  const { startIso, endIso } = getLocalDayRangeUtc(todayStr, user.timezone);
  const weekEndIso = new Date(now.getTime() + 7 * 86_400_000).toISOString();

  const [todayEvents, upcomingEvents] = await Promise.all([
    queryEventsInRange(startIso, endIso, user.currencies, user.impacts),
    queryEventsInRange(now.toISOString(), weekEndIso, user.currencies, user.impacts),
  ]);

  const sortedUpcoming = sortEvents(upcomingEvents).filter((e) => !e.is_time_masked);
  return {
    todayEvents,
    nextEvent: sortedUpcoming[0] ?? null,
  };
}

function getBoundsForMode(
  mode: CalendarMode,
  user: BotUser,
): { startDate: string; endDate: string; startIso: string; endIso: string } {
  const now = new Date();
  const todayStr = getLocalParts(now, user.timezone).dateStr;

  if (mode === "today") {
    const { startIso, endIso } = getLocalDayRangeUtc(todayStr, user.timezone);
    return { startDate: todayStr, endDate: todayStr, startIso, endIso };
  }
  if (mode === "tomorrow") {
    const tomStr = addCalendarDays(todayStr, 1);
    const { startIso, endIso } = getLocalDayRangeUtc(tomStr, user.timezone);
    return { startDate: tomStr, endDate: tomStr, startIso, endIso };
  }
  if (mode === "yesterday") {
    const yestStr = addCalendarDays(todayStr, -1);
    const { startIso, endIso } = getLocalDayRangeUtc(yestStr, user.timezone);
    return { startDate: yestStr, endDate: yestStr, startIso, endIso };
  }
  if (mode === "week") {
    const dow = getLocalWeekday(todayStr);
    const sun = addCalendarDays(todayStr, -dow);
    const sat = addCalendarDays(sun, 6);
    const startIso = getLocalDayRangeUtc(sun, user.timezone).startIso;
    const endIso = getLocalDayRangeUtc(sat, user.timezone).endIso;
    return { startDate: sun, endDate: sat, startIso, endIso };
  }
  if (mode === "nextweek") {
    const dow = getLocalWeekday(todayStr);
    const nextSun = addCalendarDays(todayStr, 7 - dow);
    const nextSat = addCalendarDays(nextSun, 6);
    const startIso = getLocalDayRangeUtc(nextSun, user.timezone).startIso;
    const endIso = getLocalDayRangeUtc(nextSat, user.timezone).endIso;
    return { startDate: nextSun, endDate: nextSat, startIso, endIso };
  }
  if (mode === "range") {
    const startDate = user.ui_state?.range_start ?? addCalendarDays(todayStr, -6);
    const endDate = user.ui_state?.range_end ?? todayStr;
    const startIso = getLocalDayRangeUtc(startDate, user.timezone).startIso;
    const endIso = getLocalDayRangeUtc(endDate, user.timezone).endIso;
    return { startDate, endDate, startIso, endIso };
  }
  // upcoming
  const endDate = addCalendarDays(todayStr, 7);
  return {
    startDate: todayStr,
    endDate,
    startIso: now.toISOString(),
    endIso: new Date(now.getTime() + 7 * 86_400_000).toISOString(),
  };
}

async function loadCalendarEvents(
  mode: CalendarMode,
  user: BotUser,
  forceRefresh = false,
): Promise<{ events: EconomicEvent[]; startDate: string; endDate: string }> {
  const bounds = getBoundsForMode(mode, user);
  await ensureRangeSynced(bounds.startDate, bounds.endDate, forceRefresh);
  const events = await queryEventsInRange(
    bounds.startIso,
    bounds.endIso,
    user.currencies,
    user.impacts,
  );
  return { events, startDate: bounds.startDate, endDate: bounds.endDate };
}

async function showDashboard(chatId: number, user: BotUser, editMsgId?: number): Promise<void> {
  let syncState = await getSyncState();
  if (syncState.events_count === 0) {
    await syncCalendarIfNeeded(true);
    syncState = await getSyncState();
  }
  const { todayEvents, nextEvent } = await loadDashboardData(user);
  const baseMiniUrl = Deno.env.get("MINI_APP_URL")?.trim();
  const userMiniUrl = baseMiniUrl
    ? buildUserMiniAppUrl(baseMiniUrl, await signMiniAppToken(chatId))
    : undefined;
  const view = renderDashboard(user, syncState, todayEvents, nextEvent, userMiniUrl);
  if (editMsgId) {
    await editMessageText(chatId, editMsgId, view.text, view.keyboard);
    if (!user.welcome_shown) await updateUser(chatId, { welcome_shown: true });
  } else {
    const sent = await sendMessage(chatId, view.text, view.keyboard);
    const patch: Partial<BotUser> = {};
    if (sent.message_id) patch.dashboard_message_id = sent.message_id;
    if (!user.welcome_shown) patch.welcome_shown = true;
    if (Object.keys(patch).length > 0) await updateUser(chatId, patch);
  }
}

async function sendTodaySummaryToUser(user: BotUser): Promise<void> {
  const now = new Date();
  const todayStr = getLocalParts(now, user.timezone).dateStr;
  const { startIso, endIso } = getLocalDayRangeUtc(todayStr, user.timezone);
  const events = await queryEventsInRange(startIso, endIso, user.currencies, user.impacts);
  const blocks = formatDailySummaryBlocks(user, events, now);
  await sendLongMessage(user.chat_id, blocks, [
    [
      { text: "🗓 تقویم این هفته", callback_data: "cal:week:0", style: "success" },
      { text: "🏠 داشبورد اصلی", callback_data: "menu:dashboard", style: "primary" },
    ],
  ]);
}

async function sendJoinChannelGate(chatId: number, editMsgId?: number): Promise<void> {
  const gateText = [
    `\u200F🔒 <b>عضویت اجباری در کانال قیمت لحظه‌ای | طلا، ارز</b>`,
    ``,
    `\u200Fبرای شروع و استفاده رایگان از امکانات ربات (تقویم اقتصادی، قیمت لحظه‌ای، هشدار قیمت و مینی‌اپ) و همچنین جستجوی قیمت در گروه‌ها، ابتدا در کانال ما عضو شوید:`,
    ``,
    `📢 <b>@TimePrice7</b>`,
    ``,
    `\u200F👇 پس از عضویت، روی دکمه <b>«✅ عضو شدم / بررسی مجدد»</b> بزنید:`,
  ].join("\n");

  const gateKeyboard = [
    [{ text: "📢 عضویت در کانال @TimePrice7", url: "https://t.me/TimePrice7", style: "primary" as const }],
    [{ text: "✅ عضو شدم / بررسی مجدد", callback_data: "action:check_join", style: "success" as const }],
  ];

  if (editMsgId) {
    try {
      await editMessageText(chatId, editMsgId, gateText, gateKeyboard);
      return;
    } catch {
      // Fallback to fresh message
    }
  }
  await sendMessage(chatId, gateText, gateKeyboard);
}

async function handleTextMessage(msg: {
  chat: { id: number };
  from?: { id?: number; username?: string; first_name?: string };
  text?: string;
  caption?: string;
  document?: { file_id: string; file_name?: string; file_size?: number };
}): Promise<void> {
  const chatId = msg.chat.id;
  const userId = msg.from?.id ?? chatId;
  const text = (msg.text ?? "").trim();
  let user = await getOrCreateUser(chatId, msg.from?.username, msg.from?.first_name);

  // Admin can upload an .apk document to set the downloadable Android release inside /app
  if (
    isAdminChat(userId) &&
    msg.document?.file_name &&
    msg.document.file_name.toLowerCase().endsWith(".apk")
  ) {
    const cap = (msg.caption ?? "").trim();
    const versionMatch = cap.match(/(\d+\.\d+\.\d+)/);
    const prev = await getLatestAppRelease().catch(() => null);
    const nextVer = versionMatch ? versionMatch[1] : (prev?.version_name || "1.0.0");
    const nextCode = (prev?.version_code ?? 0) + 1;
    await upsertAppRelease({
      version_name: nextVer,
      version_code: nextCode,
      apk_file_id: msg.document.file_id,
      release_notes: cap || `نسخه ${nextVer}`,
    });
    await sendMessage(
      chatId,
      `✅ فایل نصبی اندروید با موفقیت روی ربات ثبت شد!\n📦 فایل: <code>${escapeHtml(msg.document.file_name)}</code>\n🏷 نسخه: <b>${escapeHtml(nextVer)}</b>\n\nهمه کاربران از طریق <code>/app</code> می‌توانند مستقیم دانلود کنند.`,
    );
    return;
  }

  if (!isAdminChat(userId) && !(await isChannelMember(userId, "@TimePrice7"))) {
    await sendJoinChannelGate(chatId);
    return;
  }

  if (text === "/cancel") {
    user = await updateUser(chatId, {
      ui_state: {
        range_start: user.ui_state?.range_start,
        range_end: user.ui_state?.range_end,
      },
    });
    await showDashboard(chatId, user);
    return;
  }

  // Handle awaiting custom input
  if (!text.startsWith("/") && user.ui_state?.awaiting) {
    const mode = user.ui_state.awaiting;
    const baseState = {
      range_start: user.ui_state?.range_start,
      range_end: user.ui_state?.range_end,
    };

    if (mode === "daily_time") {
      const parsed = parseTimeInputHHMM(text);
      if (!parsed) {
        await sendMessage(
          chatId,
          "⚠️ فرمت ساعت معتبر نیست. لطفاً ساعت را به‌صورت ۲۴ ساعته مثل <code>09:30</code> یا <code>10:00</code> بفرستید:",
          [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
        );
        return;
      }
      user = await updateUser(chatId, {
        daily_time: parsed,
        daily_enabled: true,
        last_daily_sent_date: null,
        ui_state: baseState,
      });
      await sendMessage(chatId, `✅ ساعت گزارش روزانه روی <b>${parsed}</b> تنظیم شد.`);
      const view = renderDailySettingsMenu(user);
      await sendMessage(chatId, view.text, view.keyboard);
      return;
    }

    if (mode === "reminder_minutes") {
      const mins = parseReminderMinutes(text);
      if (mins === null) {
        await sendMessage(
          chatId,
          "⚠️ عدد معتبر نیست. لطفاً یک عدد بین <b>1 تا 240</b> دقیقه ارسال کنید (مثلاً <code>15</code> یا <code>20</code>):",
          [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
        );
        return;
      }
      user = await updateUser(chatId, {
        reminder_minutes: mins,
        reminder_enabled: true,
        ui_state: baseState,
      });
      await sendMessage(chatId, `✅ یادآور قبل از خبر روی <b>${mins} دقیقه</b> تنظیم شد.`);
      const view = renderReminderSettingsMenu(user);
      await sendMessage(chatId, view.text, view.keyboard);
      return;
    }

    if (mode === "timezone") {
      const tz = normalizeTimezoneInput(text);
      if (!tz) {
        await sendMessage(
          chatId,
          "⚠️ منطقه زمانی معتبر نیست. نمونه‌های صحیح:\n<code>Asia/Tehran</code>\n<code>Europe/London</code>\n<code>America/New_York</code>\n<code>UTC+03:30</code>",
          [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
        );
        return;
      }
      user = await updateUser(chatId, { timezone: tz, ui_state: baseState });
      await sendMessage(chatId, `✅ منطقه زمانی روی <code>${tz}</code> تنظیم شد.`);
      const view = renderTimezoneMenu(user);
      await sendMessage(chatId, view.text, view.keyboard);
      return;
    }

    if (mode === "date_range") {
      const parsed = parseDateRangeInput(text);
      if ("error" in parsed) {
        await sendMessage(
          chatId,
          parsed.error,
          [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
        );
        return;
      }
      user = await updateUser(chatId, {
        ui_state: { range_start: parsed.start, range_end: parsed.end },
      });
      const { events, startDate, endDate } = await loadCalendarEvents("range", user);
      const view = renderCalendarPage("range", events, user, 0, {
        start: startDate,
        end: endDate,
      });
      await sendMessage(chatId, view.text, view.keyboard);
      return;
    }

    if (mode === "session_start" || mode === "session_end") {
      const parsed = parseTimeInputHHMM(text);
      if (!parsed) {
        await sendMessage(
          chatId,
          "⚠️ فرمت ساعت معتبر نیست. لطفاً ساعت را به‌صورت ۲۴ ساعته بفرستید (مثال: <code>11:30</code> یا <code>20:00</code>):",
          [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
        );
        return;
      }
      const patch = mode === "session_start"
        ? { session_start: parsed, session_enabled: true, ui_state: baseState }
        : { session_end: parsed, session_enabled: true, ui_state: baseState };
      user = await updateUser(chatId, patch);
      await sendMessage(
        chatId,
        `✅ ساعت ${mode === "session_start" ? "شروع" : "پایان"} سشن روی <b>${parsed}</b> تنظیم شد.`,
      );
      const view = renderSessionMenu(user);
      await sendMessage(chatId, view.text, view.keyboard);
      return;
    }

    if (mode === "session_pre_start" || mode === "session_pre_end") {
      const mins = parseSessionNotifyMinutes(text);
      if (mins === null) {
        await sendMessage(
          chatId,
          "⚠️ عدد معتبر نیست. یک عدد بین <b>0 تا 240</b> دقیقه بفرستید (<code>0</code> یعنی دقیقاً لحظه شروع/پایان):",
          [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
        );
        return;
      }
      const patch = mode === "session_pre_start"
        ? { session_pre_start_min: mins, session_enabled: true, ui_state: baseState }
        : { session_pre_end_min: mins, session_enabled: true, ui_state: baseState };
      user = await updateUser(chatId, patch);
      await sendMessage(
        chatId,
        `✅ هشدار ${mode === "session_pre_start" ? "قبل از شروع" : "قبل از پایان"} سشن روی <b>${mins} دقیقه</b> تنظیم شد.`,
      );
      const view = renderSessionMenu(user);
      await sendMessage(chatId, view.text, view.keyboard);
      return;
    }

    if (mode === "session_name") {
      const cleanName = text.slice(0, 40).trim();
      if (!cleanName) {
        await sendMessage(
          chatId,
          "⚠️ نام سشن نمی‌تواند خالی باشد.",
          [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
        );
        return;
      }
      user = await updateUser(chatId, { session_name: cleanName, ui_state: baseState });
      await sendMessage(chatId, `✅ نام سشن به <b>${cleanName}</b> تغییر یافت.`);
      const view = renderSessionMenu(user);
      await sendMessage(chatId, view.text, view.keyboard);
      return;
    }

    if (mode === "price_interval") {
      const cleaned = normalizeDigits(text);
      const hrs = /^\d{1,2}$/.test(cleaned) ? Number(cleaned) : NaN;
      if (!Number.isInteger(hrs) || hrs < 1 || hrs > 24) {
        await sendMessage(
          chatId,
          "⚠️ عدد معتبر نیست. لطفاً یک عدد بین <b>1 تا 24</b> ساعت بفرستید (مثلاً <code>1</code> یا <code>4</code>):",
          [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
        );
        return;
      }
      user = await updateUser(chatId, {
        price_interval_hours: hrs,
        price_enabled: true,
        ui_state: baseState,
      });
      await sendMessage(chatId, `✅ گزارش قیمت هر <b>${hrs} ساعت</b> یک‌بار تنظیم شد.`);
      const view = renderPriceSettingsMenu(user);
      await sendMessage(chatId, view.text, view.keyboard);
      return;
    }

    if (mode === "price_target_input") {
      const symId = user.ui_state.pending_alert_symbol ?? "";
      const cond = user.ui_state.pending_alert_condition ?? "above";
      const asset = ASSET_BY_ID.get(symId);
      if (!asset) {
        user = await updateUser(chatId, { ui_state: baseState });
        await showDashboard(chatId, user);
        return;
      }
      const cleaned = normalizeDigits(text).replace(/[,\s٬_]/g, "").replace(/٫/g, ".");
      const parsedVal = Number(cleaned);
      if (!Number.isFinite(parsedVal) || parsedVal <= 0) {
        await sendMessage(
          chatId,
          "⚠️ عدد واردشده معتبر نیست. لطفاً فقط عدد مثبت بفرستید (مثال: <code>95000</code> یا <code>26500000</code>):",
          [[{ text: "❌ انصراف", callback_data: "menu:price_targets", style: "danger" }]],
        );
        return;
      }
      const storedTarget = asset.unit === "ریال" ? parsedVal * 10 : parsedVal;
      await createPriceTargetAlert(chatId, symId, cond, storedTarget);
      user = await updateUser(chatId, { ui_state: baseState });
      const condLabel = cond === "above" ? "📈 عبور از" : "📉 افت به";
      await sendMessage(
        chatId,
        `✅ هشدار قیمت برای ${asset.emoji} <b>${escapeHtml(asset.nameFa)}</b> (${condLabel} <b>${escapeHtml(formatAssetPriceDisplay(asset, storedTarget))}</b>) ثبت شد.`,
      );
      const alerts = await getPriceTargetAlerts(chatId, true);
      const qList = await fetchMarketQuotes(alerts.map((a) => a.symbol_id)).catch(() => [] as MarketQuote[]);
      const qMap = new Map(qList.map((q) => [q.id, q]));
      const view = renderPriceTargetsMenu(user, alerts, qMap);
      await sendMessage(chatId, view.text, view.keyboard);
      return;
    }

    if (mode === "admin_broadcast_text" && isAdminChat(chatId)) {
      user = await updateUser(chatId, {
        ui_state: {
          ...baseState,
          pending_broadcast_text: text,
        },
      });
      const stats = await getAdminStats();
      await sendMessage(
        chatId,
        `📣 <b>پیش‌نمایش پیام همگانی برای ${stats.activeUsers} کاربر فعال:</b>\n〰️〰️〰️〰️〰️〰️〰️〰️〰️〰️\n\n${text}\n\n〰️〰️〰️〰️〰️〰️〰️〰️〰️〰️\nآیا این پیام به همه ارسال شود؟`,
        [
          [{ text: `✅ تایید و ارسال به ${stats.activeUsers} کاربر`, callback_data: "admin:broadcast:confirm", style: "success" }],
          [{ text: "❌ انصراف و بازگشت", callback_data: "admin:menu", style: "danger" }],
        ],
      );
      return;
    }

    if (mode === "admin_channel_post_text" && isAdminChat(chatId)) {
      user = await updateUser(chatId, { ui_state: baseState });
      await sendMessage("@TimePrice7", text);
      await sendMessage(chatId, "✅ پست دلخواه شما با موفقیت در کانال <b>@TimePrice7</b> منتشر شد.");
      const [stats, ch] = await Promise.all([
        getAdminStats(),
        getChannelSchedule("@TimePrice7"),
      ]);
      const view = renderAdminDashboardView(stats, ch);
      await sendMessage(chatId, view.text, view.keyboard);
      return;
    }

    if (mode === "admin_quiet_range" && isAdminChat(chatId)) {
      const norm = normalizeDigits(text).trim();
      const m = norm.match(/(\d{1,2})\s*:\s*(\d{2})\D+(\d{1,2})\s*:\s*(\d{2})/);
      if (!m) {
        await sendMessage(
          chatId,
          "⚠️ فرمت ساعت معتبر نیست! لطفاً بازه شروع و پایان را به‌صورت زیر بفرستید:\nمثال: <code>00:00-07:00</code> یا <code>23:30 تا 06:30</code>",
          [[{ text: "❌ انصراف", callback_data: "admin:quiet", style: "danger" }]],
        );
        return;
      }
      const sh = Number(m[1]);
      const sm = Number(m[2]);
      const eh = Number(m[3]);
      const em = Number(m[4]);
      if (sh > 23 || sm > 59 || eh > 23 || em > 59) {
        await sendMessage(
          chatId,
          "⚠️ ساعت باید بین 00 تا 23 و دقیقه بین 00 تا 59 باشد. دوباره بفرستید:",
          [[{ text: "❌ انصراف", callback_data: "admin:quiet", style: "danger" }]],
        );
        return;
      }
      const startStr = `${String(sh).padStart(2, "0")}:${String(sm).padStart(2, "0")}`;
      const endStr = `${String(eh).padStart(2, "0")}:${String(em).padStart(2, "0")}`;
      await updateChannelSchedule("@TimePrice7", {
        quiet_enabled: true,
        quiet_start: startStr,
        quiet_end: endStr,
      });
      user = await updateUser(chatId, { ui_state: baseState });
      await sendMessage(
        chatId,
        `✅ ساعات سکوت با موفقیت فعال و روی <code>${startStr}</code> تا <code>${endStr}</code> تنظیم شد.`,
      );
      const updatedCh = await getChannelSchedule("@TimePrice7");
      const view = renderAdminQuietView(updatedCh);
      await sendMessage(chatId, view.text, view.keyboard);
      return;
    }
  }

  // Clear any stale awaiting state when a command is issued
  if (user.ui_state?.awaiting) {
    user = await updateUser(chatId, {
      ui_state: {
        range_start: user.ui_state?.range_start,
        range_end: user.ui_state?.range_end,
      },
    });
  }

  const parts = text.trim().split(/\s+/);
  const cmd = parts[0].split("@")[0].toLowerCase();
  const startArg = (parts[1] ?? "").trim().toLowerCase();

  if (cmd === "/start" || cmd === "/dashboard") {
    const miniAppUrl = Deno.env.get("MINI_APP_URL")?.trim();
    if (cmd === "/start" && miniAppUrl && !user.welcome_shown) {
      const userMiniUrl = buildUserMiniAppUrl(
        miniAppUrl,
        await signMiniAppToken(chatId),
      );
      await sendPersistentWebAppBar(
        chatId,
        "✨ دکمه دسترسی سریع به <b>مینی‌اپ شیشه‌ای Time Price</b> در پایین صفحه فعال شد:",
        "🚀 باز کردن مینی‌اپ Time Price",
        userMiniUrl,
      );
    }
    if (cmd === "/start" && (startArg === "app" || startArg === "app_guide")) {
      if (!user.welcome_shown) {
        user = await updateUser(chatId, { welcome_shown: true });
      }
      const release = await getLatestAppRelease().catch(() => null);
      const view = startArg === "app_guide"
        ? renderAppInstallGuideView(release)
        : renderAppHubView(user, release, null);
      await sendMessage(chatId, view.text, view.keyboard);
      return;
    }
    await showDashboard(chatId, user);
    return;
  }

  if (
    cmd === "/today" ||
    cmd === "/tomorrow" ||
    cmd === "/yesterday" ||
    cmd === "/week" ||
    cmd === "/nextweek" ||
    cmd === "/upcoming"
  ) {
    const syncState = await getSyncState();
    if (syncState.events_count === 0) await syncCalendarIfNeeded(true);
    const mode = cmd.slice(1) as CalendarMode;
    const { events } = await loadCalendarEvents(mode, user);
    const view = renderCalendarPage(mode, events, user, 0);
    await sendMessage(chatId, view.text, view.keyboard);
    return;
  }

  if (cmd === "/range") {
    const view = renderRangeMenu(user);
    await sendMessage(chatId, view.text, view.keyboard);
    return;
  }

  if (cmd === "/settings") {
    const view = renderSettingsMenu(user);
    await sendMessage(chatId, view.text, view.keyboard);
    return;
  }

  if (cmd === "/session") {
    const view = renderSessionMenu(user);
    await sendMessage(chatId, view.text, view.keyboard);
    return;
  }

  if (cmd === "/prices") {
    const quotes = await fetchMarketQuotes(
      user.price_symbols.length > 0 ? user.price_symbols : POPULAR_PRICE_SYMBOLS,
    );
    const view = renderLivePricesView(user, quotes, false);
    await sendMessage(chatId, view.text, view.keyboard);
    return;
  }

  if (cmd === "/alerts") {
    const alerts = await getPriceTargetAlerts(chatId, true);
    const qList = alerts.length > 0
      ? await fetchMarketQuotes(alerts.map((a) => a.symbol_id)).catch(() => [] as MarketQuote[])
      : [];
    const qMap = new Map(qList.map((q) => [q.id, q]));
    const view = renderPriceTargetsMenu(user, alerts, qMap);
    await sendMessage(chatId, view.text, view.keyboard);
    return;
  }

  if (cmd === "/app") {
    const release = await getLatestAppRelease().catch(() => null);
    const view = renderAppHubView(user, release, null);
    await sendMessage(chatId, view.text, view.keyboard);
    return;
  }

  if (cmd === "/admin") {
    if (!isAdminChat(chatId)) {
      await sendMessage(chatId, "⛔️ این بخش فقط مخصوص ادمین ربات است.");
      return;
    }
    const [stats, ch] = await Promise.all([
      getAdminStats(),
      getChannelSchedule("@TimePrice7"),
    ]);
    const view = renderAdminDashboardView(stats, ch);
    await sendMessage(chatId, view.text, view.keyboard);
    return;
  }

  if (cmd === "/sync") {
    const res = await syncCalendarIfNeeded(true);
    await sendMessage(chatId, `🔄 ${res.message}`);
    await showDashboard(chatId, user);
    return;
  }

  if (cmd === "/help") {
    const view = renderHelpView();
    await sendMessage(chatId, view.text, view.keyboard);
    return;
  }

  // Any unrecognized message (not a known bot command and not an active input prompt)
  await sendMessage(
    chatId,
    [
      `⚠️ <b>این پیام درست نیست یا متن دستوری برای این بخش تنظیم نشده است.</b>`,
      ``,
      `لطفاً پیام متفرقه ارسال نکنید و فقط از دکمه‌های منوی ربات یا دستورات آماده استفاده کنید:`,
    ].join("\n"),
    [[{ text: "🏠 داشبورد اصلی ربات", callback_data: "menu:dashboard", style: "primary" }]],
  );
}

async function handleCallbackQuery(cq: {
  id: string;
  from: { id: number; username?: string; first_name?: string };
  message?: { chat: { id: number }; message_id: number };
  data?: string;
}): Promise<void> {
  const data = cq.data ?? "";
  const chatId = cq.message?.chat.id ?? cq.from.id;
  const userId = cq.from.id;
  const messageId = cq.message?.message_id;
  let user = await getOrCreateUser(chatId, cq.from.username, cq.from.first_name);

  if (data === "action:check_join") {
    const member = isAdminChat(userId) || await isChannelMember(userId, "@TimePrice7");
    if (!member) {
      await answerCallbackQuery(
        cq.id,
        "❌ هنوز عضو کانال @TimePrice7 نشده‌اید! لطفاً ابتدا عضو شوید و دوباره بزنید.",
        true,
      );
      return;
    }
    await answerCallbackQuery(cq.id, "✅ عضویت شما تایید شد! خوش آمدید 🎉");
    const miniAppUrl = Deno.env.get("MINI_APP_URL")?.trim();
    if (miniAppUrl) {
      const userMiniUrl = buildUserMiniAppUrl(miniAppUrl, await signMiniAppToken(chatId));
      await sendPersistentWebAppBar(
        chatId,
        "✨ دکمه دسترسی سریع به <b>مینی‌اپ شیشه‌ای</b> در پایین صفحه فعال شد:",
        "🚀 باز کردن مینی‌اپ شیشه‌ای",
        userMiniUrl,
      );
    }
    if (messageId) {
      await deleteMessage(chatId, messageId).catch(() => {});
    }
    await showDashboard(chatId, user);
    return;
  }

  if (!isAdminChat(userId) && !(await isChannelMember(userId, "@TimePrice7"))) {
    await answerCallbackQuery(cq.id, "🔒 ابتدا باید عضو کانال @TimePrice7 شوید!", true);
    await sendJoinChannelGate(chatId, messageId);
    return;
  }

  if (data === "menu:dashboard" || data === "action:cancel_input") {
    if (user.ui_state?.awaiting) {
      user = await updateUser(chatId, {
        ui_state: {
          range_start: user.ui_state?.range_start,
          range_end: user.ui_state?.range_end,
        },
      });
    }
    await answerCallbackQuery(cq.id);
    await showDashboard(chatId, user, messageId);
    return;
  }

  if (data === "menu:settings") {
    await answerCallbackQuery(cq.id);
    const view = renderSettingsMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "menu:news") {
    await answerCallbackQuery(cq.id);
    const { events } = await loadCalendarEvents("today", user);
    const view = renderNewsHubMenu(user, events.length);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "menu:range") {
    await answerCallbackQuery(cq.id);
    const view = renderRangeMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "menu:currencies") {
    await answerCallbackQuery(cq.id);
    const view = renderCurrencyMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "menu:impacts") {
    await answerCallbackQuery(cq.id);
    const view = renderImpactMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "menu:daily") {
    await answerCallbackQuery(cq.id);
    const view = renderDailySettingsMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "menu:reminder") {
    await answerCallbackQuery(cq.id);
    const view = renderReminderSettingsMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "menu:timezone") {
    await answerCallbackQuery(cq.id);
    const view = renderTimezoneMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "menu:help") {
    await answerCallbackQuery(cq.id);
    const view = renderHelpView();
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data.startsWith("cal:") || data.startsWith("calrefresh:")) {
    const parts = data.split(":");
    const isRefresh = parts[0] === "calrefresh";
    const mode = parts[1] as CalendarMode;
    const page = Number(parts[2] ?? "0") || 0;
    if (isRefresh) {
      await answerCallbackQuery(cq.id, "در حال دریافت جدیدترین داده‌های اقتصادی... 🔄");
    } else {
      await answerCallbackQuery(cq.id);
    }
    const { events, startDate, endDate } = await loadCalendarEvents(mode, user, isRefresh);
    const view = renderCalendarPage(
      mode,
      events,
      user,
      page,
      mode === "range" ? { start: startDate, end: endDate } : undefined,
    );
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data.startsWith("range:preset:")) {
    const preset = data.slice("range:preset:".length);
    const todayStr = getLocalParts(new Date(), user.timezone).dateStr;
    let start = todayStr;
    let end = todayStr;

    if (preset === "last3") {
      start = addCalendarDays(todayStr, -2);
      end = todayStr;
    } else if (preset === "lastweek") {
      const dow = getLocalWeekday(todayStr);
      start = addCalendarDays(todayStr, -dow - 7);
      end = addCalendarDays(start, 6);
    } else if (preset === "last7") {
      start = addCalendarDays(todayStr, -6);
      end = todayStr;
    } else if (preset === "next14") {
      start = todayStr;
      end = addCalendarDays(todayStr, 13);
    }

    await answerCallbackQuery(cq.id, "در حال بارگذاری اخبار بازه انتخابی... 📆");
    user = await updateUser(chatId, {
      ui_state: { range_start: start, range_end: end },
    });
    const { events } = await loadCalendarEvents("range", user);
    const view = renderCalendarPage("range", events, user, 0, { start, end });
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "range:custom") {
    await updateUser(chatId, {
      ui_state: {
        range_start: user.ui_state?.range_start,
        range_end: user.ui_state?.range_end,
        awaiting: "date_range",
      },
    });
    await answerCallbackQuery(cq.id);
    await sendMessage(
      chatId,
      [
        `📆 <b>ورود تاریخ یا بازه زمانی دلخواه</b>`,
        ``,
        `لطفاً تاریخ را به شمسی یا میلادی بفرستید:`,
        `• <b>یک روز:</b> <code>2026-11-20</code> یا <code>1405/08/29</code>`,
        `• <b>بازه زمانی:</b> <code>2026-11-15 تا 2026-11-25</code> یا <code>1405/08/24 تا 1405/09/04</code>`,
      ].join("\n"),
      [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
    );
    return;
  }

  if (data.startsWith("curr:toggle:")) {
    const code = data.slice("curr:toggle:".length);
    const set = new Set(user.currencies);
    if (set.has(code)) set.delete(code);
    else set.add(code);
    const ordered = ALL_CURRENCIES.filter((c) => set.has(c));
    user = await updateUser(chatId, { currencies: ordered });
    await answerCallbackQuery(cq.id, `${code} ${set.has(code) ? "فعال شد ✅" : "حذف شد ✖️"}`);
    const view = renderCurrencyMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data.startsWith("curr:preset:")) {
    const preset = data.slice("curr:preset:".length);
    const next = preset === "all"
      ? [...ALL_CURRENCIES]
      : preset === "majors"
      ? [...MAJOR_CURRENCIES]
      : [];
    user = await updateUser(chatId, { currencies: next });
    await answerCallbackQuery(cq.id, "فیلتر ارزها بروزرسانی شد ✅");
    const view = renderCurrencyMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data.startsWith("imp:toggle:")) {
    const imp = data.slice("imp:toggle:".length) as ImpactLevel;
    const set = new Set(user.impacts);
    if (set.has(imp)) set.delete(imp);
    else set.add(imp);
    const ordered = ALL_IMPACTS.filter((i) => set.has(i));
    user = await updateUser(chatId, { impacts: ordered });
    await answerCallbackQuery(cq.id, `${imp} ${set.has(imp) ? "فعال شد ✅" : "حذف شد ✖️"}`);
    const view = renderImpactMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data.startsWith("imp:preset:")) {
    const preset = data.slice("imp:preset:".length);
    const next: ImpactLevel[] = preset === "high"
      ? ["High"]
      : preset === "high_med"
      ? ["High", "Medium"]
      : [...ALL_IMPACTS];
    user = await updateUser(chatId, { impacts: next });
    await answerCallbackQuery(cq.id, "درجه اهمیت بروزرسانی شد ✅");
    const view = renderImpactMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "daily:toggle") {
    user = await updateUser(chatId, { daily_enabled: !user.daily_enabled });
    await answerCallbackQuery(
      cq.id,
      user.daily_enabled ? "گزارش روزانه فعال شد 🟢" : "گزارش روزانه غیرفعال شد 🔴",
    );
    const view = renderDailySettingsMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data.startsWith("daily:set:")) {
    const timeVal = data.slice("daily:set:".length);
    user = await updateUser(chatId, {
      daily_time: timeVal,
      daily_enabled: true,
      last_daily_sent_date: null,
    });
    await answerCallbackQuery(cq.id, `ساعت گزارش روزانه روی ${timeVal} تنظیم شد ✅`);
    const view = renderDailySettingsMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "daily:custom") {
    await updateUser(chatId, {
      ui_state: {
        range_start: user.ui_state?.range_start,
        range_end: user.ui_state?.range_end,
        awaiting: "daily_time",
      },
    });
    await answerCallbackQuery(cq.id);
    await sendMessage(
      chatId,
      "✏️ لطفاً ساعت دلخواه گزارش روزانه را به فرمت ۲۴ ساعته ارسال کنید (مثال: <code>09:30</code> یا <code>10:00</code>):",
      [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
    );
    return;
  }

  if (data === "rem:toggle") {
    user = await updateUser(chatId, { reminder_enabled: !user.reminder_enabled });
    await answerCallbackQuery(
      cq.id,
      user.reminder_enabled ? "یادآور قبل خبر فعال شد 🟢" : "یادآور قبل خبر غیرفعال شد 🔴",
    );
    const view = renderReminderSettingsMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data.startsWith("rem:set:")) {
    const mins = Number(data.slice("rem:set:".length));
    if (Number.isInteger(mins) && mins >= 1 && mins <= 240) {
      user = await updateUser(chatId, {
        reminder_minutes: mins,
        reminder_enabled: true,
      });
      await answerCallbackQuery(cq.id, `یادآور روی ${mins} دقیقه قبل از خبر تنظیم شد ✅`);
      const view = renderReminderSettingsMenu(user);
      if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    }
    return;
  }

  if (data === "rem:custom") {
    await updateUser(chatId, {
      ui_state: {
        range_start: user.ui_state?.range_start,
        range_end: user.ui_state?.range_end,
        awaiting: "reminder_minutes",
      },
    });
    await answerCallbackQuery(cq.id);
    await sendMessage(
      chatId,
      "✏️ چند دقیقه قبل از خبر یادآوری ارسال شود؟ یک عدد بین <b>1 تا 240</b> بفرستید (مثال: <code>15</code> یا <code>20</code>):",
      [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
    );
    return;
  }

  if (data.startsWith("tz:set:")) {
    const tz = data.slice("tz:set:".length);
    user = await updateUser(chatId, { timezone: tz });
    await answerCallbackQuery(cq.id, `منطقه زمانی روی ${tz} تنظیم شد ✅`);
    const view = renderTimezoneMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "tz:custom") {
    await updateUser(chatId, {
      ui_state: {
        range_start: user.ui_state?.range_start,
        range_end: user.ui_state?.range_end,
        awaiting: "timezone",
      },
    });
    await answerCallbackQuery(cq.id);
    await sendMessage(
      chatId,
      "🌐 لطفاً نام استاندارد منطقه زمانی (مثل <code>Asia/Tehran</code> یا <code>Europe/London</code>) یا اختلاف ساعت (مثل <code>UTC+03:30</code>) را ارسال کنید:",
      [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
    );
    return;
  }

  if (data === "action:sync") {
    const res = await syncCalendarIfNeeded(true);
    await answerCallbackQuery(cq.id, res.message, false);
    await showDashboard(chatId, user, messageId);
    return;
  }

  if (data === "action:send_daily_now") {
    await answerCallbackQuery(cq.id, "در حال ارسال گزارش امروز... 📤");
    await sendTodaySummaryToUser(user);
    return;
  }

  // --- Trading Session Routes ---
  if (data === "menu:session") {
    await answerCallbackQuery(cq.id);
    const view = renderSessionMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "menu:sess_pre_start" || data === "menu:sess_pre_end") {
    await answerCallbackQuery(cq.id);
    const view = renderSessionNotifyMenu(
      user,
      data === "menu:sess_pre_start" ? "start" : "end",
    );
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "menu:sess_days") {
    await answerCallbackQuery(cq.id);
    const view = renderSessionDaysMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "sess:toggle") {
    user = await updateUser(chatId, { session_enabled: !user.session_enabled });
    await answerCallbackQuery(
      cq.id,
      user.session_enabled ? "سشن معاملاتی فعال شد 🟢" : "سشن معاملاتی غیرفعال شد 🔴",
    );
    const view = renderSessionMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "sess:ask_start" || data === "sess:ask_end") {
    const isStart = data === "sess:ask_start";
    await updateUser(chatId, {
      ui_state: {
        range_start: user.ui_state?.range_start,
        range_end: user.ui_state?.range_end,
        awaiting: isStart ? "session_start" : "session_end",
      },
    });
    await answerCallbackQuery(cq.id);
    await sendMessage(
      chatId,
      `⏰ لطفاً ساعت <b>${isStart ? "شروع" : "پایان"}</b> سشن معاملاتی خود را به فرمت ۲۴ ساعته بفرستید (مثال: <code>${isStart ? "11:30" : "20:00"}</code>):`,
      [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
    );
    return;
  }

  if (data === "sess:ask_pre_start" || data === "sess:ask_pre_end") {
    const isStart = data === "sess:ask_pre_start";
    await updateUser(chatId, {
      ui_state: {
        range_start: user.ui_state?.range_start,
        range_end: user.ui_state?.range_end,
        awaiting: isStart ? "session_pre_start" : "session_pre_end",
      },
    });
    await answerCallbackQuery(cq.id);
    await sendMessage(
      chatId,
      `🔔 چند دقیقه قبل از <b>${isStart ? "شروع" : "پایان"}</b> سشن پیام بدهم؟ یک عدد بین <b>0 تا 240</b> بفرستید (<code>0</code> یعنی دقیقاً لحظه ${isStart ? "شروع" : "پایان"}):`,
      [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
    );
    return;
  }

  if (data === "sess:ask_name") {
    await updateUser(chatId, {
      ui_state: {
        range_start: user.ui_state?.range_start,
        range_end: user.ui_state?.range_end,
        awaiting: "session_name",
      },
    });
    await answerCallbackQuery(cq.id);
    await sendMessage(
      chatId,
      `🏷 نام دلخواه برای سشن معاملاتی خود بفرستید (مثال: <code>سشن لندن و طلا</code>):`,
      [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
    );
    return;
  }

  if (data.startsWith("sess:set_pre_start:") || data.startsWith("sess:set_pre_end:")) {
    const isStart = data.startsWith("sess:set_pre_start:");
    const mins = Number(data.split(":")[2]);
    if (Number.isInteger(mins) && mins >= 0 && mins <= 240) {
      user = await updateUser(
        chatId,
        isStart
          ? { session_pre_start_min: mins, session_enabled: true }
          : { session_pre_end_min: mins, session_enabled: true },
      );
      await answerCallbackQuery(cq.id, `هشدار ${isStart ? "شروع" : "پایان"} سشن روی ${mins} دقیقه تنظیم شد ✅`);
      const view = renderSessionNotifyMenu(user, isStart ? "start" : "end");
      if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    }
    return;
  }

  if (data.startsWith("sess:day:")) {
    const dow = Number(data.slice("sess:day:".length));
    const set = new Set(user.session_days);
    if (set.has(dow)) set.delete(dow);
    else set.add(dow);
    user = await updateUser(chatId, { session_days: Array.from(set).sort() });
    await answerCallbackQuery(cq.id, "روزهای فعال بروزرسانی شد ✅");
    const view = renderSessionDaysMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "sess:days_fx" || data === "sess:days_all") {
    const days = data === "sess:days_fx" ? [1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6];
    user = await updateUser(chatId, { session_days: days });
    await answerCallbackQuery(cq.id, "روزهای هفته تنظیم شد ✅");
    const view = renderSessionDaysMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data.startsWith("sess:preset:")) {
    const pid = data.slice("sess:preset:".length);
    const preset = SESSION_PRESETS.find((p) => p.id === pid);
    if (preset) {
      const converted = convertWindowToUserTz(
        preset.start,
        preset.end,
        preset.tz,
        user.timezone,
      );
      user = await updateUser(chatId, {
        session_name: preset.name,
        session_start: converted.start,
        session_end: converted.end,
        session_enabled: true,
      });
      await answerCallbackQuery(
        cq.id,
        `${preset.name}: ${converted.start} تا ${converted.end} ✅`,
      );
      const view = renderSessionMenu(user);
      if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    }
    return;
  }

  // --- Live Market Prices Routes ---
  if (data === "prices:view" || data === "prices:refresh") {
    await answerCallbackQuery(
      cq.id,
      data === "prices:refresh" ? "در حال بروزرسانی قیمت‌های زنده بازار... 💹" : undefined,
    );
    const symbols = user.price_symbols.length > 0 ? user.price_symbols : POPULAR_PRICE_SYMBOLS;
    const quotes = await fetchMarketQuotes(symbols);
    const view = renderLivePricesView(user, quotes, false);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "menu:prices") {
    await answerCallbackQuery(cq.id);
    const view = renderPriceSettingsMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "menu:price_interval") {
    await answerCallbackQuery(cq.id);
    const view = renderPriceIntervalMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data.startsWith("menu:price_cat:")) {
    const cat = data.slice("menu:price_cat:".length) as MarketCategory;
    await answerCallbackQuery(cq.id);
    const view = renderPriceCategoryMenu(user, cat);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "price:toggle") {
    user = await updateUser(chatId, { price_enabled: !user.price_enabled });
    await answerCallbackQuery(
      cq.id,
      user.price_enabled ? "گزارش ساعتی قیمت فعال شد 🟢" : "گزارش ساعتی قیمت خاموش شد 🔴",
    );
    const view = renderPriceSettingsMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "price:toggle_mode") {
    const nextMode = user.price_notify_mode === "replace" ? "edit" : "replace";
    user = await updateUser(chatId, { price_notify_mode: nextMode });
    await answerCallbackQuery(
      cq.id,
      nextMode === "replace"
        ? "حالت ضدشلوغی: ارسال جدید + حذف قبلی 🔄"
        : "حالت ویرایش مستقیم پیام قبلی ✏️",
    );
    const view = renderPriceSettingsMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data.startsWith("price:set_int:")) {
    const hrs = Number(data.slice("price:set_int:".length));
    if (Number.isInteger(hrs) && hrs >= 1 && hrs <= 24) {
      user = await updateUser(chatId, { price_interval_hours: hrs, price_enabled: true });
      await answerCallbackQuery(cq.id, `بازه ارسال روی هر ${hrs} ساعت تنظیم شد ✅`);
      const view = renderPriceIntervalMenu(user);
      if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    }
    return;
  }

  if (data === "price:ask_int") {
    await updateUser(chatId, {
      ui_state: {
        range_start: user.ui_state?.range_start,
        range_end: user.ui_state?.range_end,
        awaiting: "price_interval",
      },
    });
    await answerCallbackQuery(cq.id);
    await sendMessage(
      chatId,
      "⏱ هر چند ساعت یک‌بار قیمت‌ها ارسال شوند؟ یک عدد بین <b>1 تا 24</b> بفرستید (مثال: <code>1</code> یا <code>4</code>):",
      [[{ text: "❌ انصراف", callback_data: "action:cancel_input", style: "danger" }]],
    );
    return;
  }

  if (data.startsWith("ptog:")) {
    const symId = data.slice("ptog:".length);
    const asset = MARKET_CATALOG.find((a) => a.id === symId);
    if (asset) {
      const set = new Set(user.price_symbols);
      if (set.has(symId)) set.delete(symId);
      else set.add(symId);
      const ordered = MARKET_CATALOG.filter((a) => set.has(a.id)).map((a) => a.id);
      user = await updateUser(chatId, { price_symbols: ordered });
      await answerCallbackQuery(cq.id, `${asset.symbol} ${set.has(symId) ? "اضافه شد ✅" : "حذف شد ✖️"}`);
      const view = renderPriceCategoryMenu(user, asset.category);
      if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    }
    return;
  }

  if (data.startsWith("pcat_all:") || data.startsWith("pcat_none:")) {
    const isAll = data.startsWith("pcat_all:");
    const cat = data.split(":")[1] as MarketCategory;
    const catIds = MARKET_CATALOG.filter((a) => a.category === cat).map((a) => a.id);
    const set = new Set(user.price_symbols);
    for (const id of catIds) {
      if (isAll) set.add(id);
      else set.delete(id);
    }
    const ordered = MARKET_CATALOG.filter((a) => set.has(a.id)).map((a) => a.id);
    user = await updateUser(chatId, { price_symbols: ordered });
    await answerCallbackQuery(cq.id, "لیست نمادها بروزرسانی شد ✅");
    const view = renderPriceCategoryMenu(user, cat);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data.startsWith("price:preset:")) {
    const preset = data.slice("price:preset:".length);
    const next = preset === "all"
      ? MARKET_CATALOG.map((a) => a.id)
      : preset === "popular"
      ? [...POPULAR_PRICE_SYMBOLS]
      : [];
    user = await updateUser(chatId, { price_symbols: next });
    await answerCallbackQuery(cq.id, "لیست قیمت‌ها بروزرسانی شد ✅");
    const view = renderPriceSettingsMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "price:send_now") {
    if (user.price_symbols.length === 0) {
      await answerCallbackQuery(cq.id, "اول حداقل یک نماد انتخاب کنید ⚠️", true);
      return;
    }
    await answerCallbackQuery(cq.id, "در حال ارسال گزارش قیمت... 💹");
    await dispatchUserPriceMessage(user, undefined, false);
    return;
  }

  if (data === "action:toggle_actual") {
    user = await updateUser(chatId, { actual_alerts_enabled: !user.actual_alerts_enabled });
    await answerCallbackQuery(
      cq.id,
      user.actual_alerts_enabled ? "اعلان لحظه‌ای نتیجه خبر روشن شد 🟢" : "اعلان لحظه‌ای نتیجه خبر خاموش شد 🔴",
    );
    const view = renderSettingsMenu(user);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  // Price Target Alerts menu & creation wizard
  if (data === "menu:price_targets") {
    if (user.ui_state?.awaiting) {
      user = await updateUser(chatId, {
        ui_state: {
          range_start: user.ui_state?.range_start,
          range_end: user.ui_state?.range_end,
        },
      });
    }
    await answerCallbackQuery(cq.id);
    const alerts = await getPriceTargetAlerts(chatId, true);
    const qList = alerts.length > 0
      ? await fetchMarketQuotes(alerts.map((a) => a.symbol_id)).catch(() => [] as MarketQuote[])
      : [];
    const qMap = new Map(qList.map((q) => [q.id, q]));
    const view = renderPriceTargetsMenu(user, alerts, qMap);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    else await sendMessage(chatId, view.text, view.keyboard);
    return;
  }

  if (data === "ptarget:new") {
    await answerCallbackQuery(cq.id);
    const view = renderPriceTargetCategoryMenu();
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data.startsWith("ptarget:cat:")) {
    const cat = data.slice("ptarget:cat:".length) as MarketCategory;
    await answerCallbackQuery(cq.id);
    const view = renderPriceTargetAssetMenu(cat);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data.startsWith("ptarget:sym:")) {
    const symId = data.slice("ptarget:sym:".length);
    const asset = ASSET_BY_ID.get(symId);
    if (!asset) {
      await answerCallbackQuery(cq.id, "نماد یافت نشد", true);
      return;
    }
    user = await updateUser(chatId, {
      ui_state: {
        range_start: user.ui_state?.range_start,
        range_end: user.ui_state?.range_end,
        pending_alert_symbol: symId,
      },
    });
    await answerCallbackQuery(cq.id);
    const quotes = await fetchMarketQuotes([symId]).catch(() => [] as MarketQuote[]);
    const view = renderPriceTargetConditionMenu(asset, quotes[0]);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    return;
  }

  if (data === "ptarget:cond:above" || data === "ptarget:cond:below") {
    const cond = data === "ptarget:cond:above" ? "above" : "below";
    const symId = user.ui_state?.pending_alert_symbol ?? "";
    const asset = ASSET_BY_ID.get(symId);
    if (!asset) {
      await answerCallbackQuery(cq.id, "لطفاً دوباره نماد را انتخاب کنید", true);
      return;
    }
    await updateUser(chatId, {
      ui_state: {
        range_start: user.ui_state?.range_start,
        range_end: user.ui_state?.range_end,
        awaiting: "price_target_input",
        pending_alert_symbol: symId,
        pending_alert_condition: cond,
      },
    });
    await answerCallbackQuery(cq.id);
    const unitHint = asset.unit === "ریال"
      ? "به <b>تومان</b> (مثلاً <code>26500000</code>)"
      : asset.unit === "$"
      ? "به <b>دلار</b> (مثلاً <code>95000</code> یا <code>3650.5</code>)"
      : "به صورت عددی (مثلاً <code>106.5</code>)";
    const condText = cond === "above" ? "📈 عبور از سقف (بیشتر یا مساوی)" : "📉 افت به کف (کمتر یا مساوی)";
    await sendMessage(
      chatId,
      `${asset.emoji} <b>${escapeHtml(asset.nameFa)}</b>\nشرط انتخابی: <b>${condText}</b>\n\nلطفاً عدد قیمت هدف را ${unitHint} تایپ کنید و بفرستید:`,
      [[{ text: "❌ انصراف", callback_data: "menu:price_targets", style: "danger" }]],
    );
    return;
  }

  if (data.startsWith("ptarget:del:")) {
    const alertId = Number(data.slice("ptarget:del:".length));
    if (Number.isInteger(alertId) && alertId > 0) {
      await deletePriceTargetAlert(chatId, alertId);
      await answerCallbackQuery(cq.id, "هشدار حذف شد 🗑");
      const alerts = await getPriceTargetAlerts(chatId, true);
      const qList = alerts.length > 0
        ? await fetchMarketQuotes(alerts.map((a) => a.symbol_id)).catch(() => [] as MarketQuote[])
        : [];
      const qMap = new Map(qList.map((q) => [q.id, q]));
      const view = renderPriceTargetsMenu(user, alerts, qMap);
      if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    }
    return;
  }

  // Android App hub, 1-time link code & APK distribution
  if (data === "menu:app") {
    await answerCallbackQuery(cq.id);
    const release = await getLatestAppRelease().catch(() => null);
    const view = renderAppHubView(user, release, null);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    else await sendMessage(chatId, view.text, view.keyboard);
    return;
  }

  if (data === "app:new_code") {
    const [activeCode, release] = await Promise.all([
      createAppLinkCode(chatId, 15),
      getLatestAppRelease().catch(() => null),
    ]);
    await answerCallbackQuery(cq.id, `کد اتصال ساخته شد: ${activeCode.code} 🔑`);
    const view = renderAppHubView(user, release, activeCode);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    else await sendMessage(chatId, view.text, view.keyboard);
    return;
  }

  if (data === "app:download_apk") {
    const release = await getLatestAppRelease().catch(() => null);
    const docRef = release?.apk_file_id || release?.apk_url;
    if (!docRef) {
      await answerCallbackQuery(cq.id, "فایل APK هنوز توسط ادمین بارگذاری نشده است ⏳", true);
      return;
    }
    await answerCallbackQuery(cq.id, "در حال ارسال فایل نصبی اندروید... 📲");
    const ver = release?.version_name || "1.0.0";
    await sendDocument(
      chatId,
      docRef,
      `📲 <b>اپلیکیشن اندروید Time Price (نسخه ${escapeHtml(ver)})</b>\n\n✅ پس از نصب می‌توانید مستقیم استفاده کنید یا با زدن /app کد اتصال یک‌بارمصرف بگیرید و تنظیمات ربات را با اپ یکی کنید.\n📢 @TimePrice7`,
      [
        [
          { text: "🔑 دریافت کد اتصال به این اکانت", callback_data: "app:new_code", style: "success" },
          { text: "📖 آموزش نصب و اتصال کد", callback_data: "app:guide", style: "primary" },
        ],
      ],
    );
    return;
  }

  if (data === "app:guide") {
    await answerCallbackQuery(cq.id);
    const release = await getLatestAppRelease().catch(() => null);
    const view = renderAppInstallGuideView(release);
    if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
    else await sendMessage(chatId, view.text, view.keyboard);
    return;
  }

  // Admin panel callbacks
  if (data.startsWith("admin:")) {
    if (!isAdminChat(chatId)) {
      await answerCallbackQuery(cq.id, "⛔️ فقط مخصوص ادمین است", true);
      return;
    }

    if (data === "admin:menu") {
      if (user.ui_state?.awaiting || user.ui_state?.pending_broadcast_text) {
        user = await updateUser(chatId, {
          ui_state: {
            range_start: user.ui_state?.range_start,
            range_end: user.ui_state?.range_end,
          },
        });
      }
      await answerCallbackQuery(cq.id);
      const [stats, ch] = await Promise.all([
        getAdminStats(),
        getChannelSchedule("@TimePrice7"),
      ]);
      const view = renderAdminDashboardView(stats, ch);
      if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
      else await sendMessage(chatId, view.text, view.keyboard);
      return;
    }

    if (data === "admin:ch:toggle") {
      const ch = await getChannelSchedule("@TimePrice7");
      const nextEnabled = !(ch?.enabled ?? false);
      await updateChannelSchedule("@TimePrice7", { enabled: nextEnabled });
      await answerCallbackQuery(cq.id, nextEnabled ? "ارسال خودکار کانال فعال شد 🟢" : "ارسال خودکار کانال متوقف شد 🔴");
      const [stats, updatedCh] = await Promise.all([
        getAdminStats(),
        getChannelSchedule("@TimePrice7"),
      ]);
      const view = renderAdminDashboardView(stats, updatedCh);
      if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
      return;
    }

    if (data.startsWith("admin:ch:int:")) {
      const mins = Number(data.slice("admin:ch:int:".length));
      if ([5, 10, 15, 30, 60].includes(mins)) {
        await updateChannelSchedule("@TimePrice7", { interval_minutes: mins });
        await answerCallbackQuery(cq.id, `بازه ارسال کانال روی هر ${mins} دقیقه تنظیم شد ✅`);
        const [stats, updatedCh] = await Promise.all([
          getAdminStats(),
          getChannelSchedule("@TimePrice7"),
        ]);
        const view = renderAdminDashboardView(stats, updatedCh);
        if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
      }
      return;
    }

    if (data === "admin:ch:mode") {
      const ch = await getChannelSchedule("@TimePrice7");
      const nextReplace = !(ch?.replace_previous ?? false);
      await updateChannelSchedule("@TimePrice7", { replace_previous: nextReplace });
      await answerCallbackQuery(
        cq.id,
        nextReplace ? "حالت جایگزینی و حذف قبلی فعال شد 🔄" : "حالت ارسال پیام جدید فعال شد 📝",
      );
      const [stats, updatedCh] = await Promise.all([
        getAdminStats(),
        getChannelSchedule("@TimePrice7"),
      ]);
      const view = renderAdminDashboardView(stats, updatedCh);
      if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
      return;
    }

    if (data === "admin:ch:send_now") {
      await answerCallbackQuery(cq.id, "در حال ارسال قیمت به @TimePrice7... ⚡");
      const ch = await getChannelSchedule("@TimePrice7");
      const buttonStyle = (ch?.last_message_id ?? 0) % 2 === 0 ? "danger" : "success";
      const post = await buildTimePriceChannelPost("@TimePrice7", ch?.timezone ?? "Asia/Tehran", buttonStyle);
      const sent = await sendMessage("@TimePrice7", post.text, post.keyboard);
      if (ch?.replace_previous && ch.last_message_id && sent.message_id && ch.last_message_id !== sent.message_id) {
        await deleteMessage("@TimePrice7", ch.last_message_id).catch(() => {});
      }
      await updateChannelSchedule("@TimePrice7", {
        last_message_id: sent.message_id ?? ch?.last_message_id ?? null,
      });
      await sendMessage(chatId, `✅ قیمت لحظه‌ای همین الان به <b>@TimePrice7</b> ارسال شد (شناسه: <code>${sent.message_id ?? "-"}</code>).`);
      return;
    }

    if (data.startsWith("admin:users:")) {
      const page = Math.max(0, Number(data.slice("admin:users:".length)) || 0);
      const perPage = 8;
      const { users, total } = await listTelegramUsers(page * perPage, perPage);
      await answerCallbackQuery(cq.id);
      const view = renderAdminUsersListView(users, page, total, perPage);
      if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
      else await sendMessage(chatId, view.text, view.keyboard);
      return;
    }

    if (data.startsWith("admin:user:")) {
      const targetId = Number(data.slice("admin:user:".length));
      if (!Number.isFinite(targetId) || targetId <= 0) {
        await answerCallbackQuery(cq.id, "شناسه کاربر معتبر نیست", true);
        return;
      }
      await answerCallbackQuery(cq.id, "در حال دریافت پروفایل کاربر... 👤");
      const [dbUser, tgChat, photoFileId] = await Promise.all([
        getBotUserByChatId(targetId),
        getChatInfo(targetId),
        getUserProfilePhotoFileId(targetId),
      ]);
      const fullName = [tgChat?.first_name ?? dbUser?.first_name, tgChat?.last_name]
        .filter(Boolean)
        .join(" ")
        .trim() || "بدون نام";
      const username = tgChat?.username ?? dbUser?.username ?? null;
      const notifyLabel = dbUser?.notify_channel === "app"
        ? "📱 فقط اپلیکیشن"
        : dbUser?.notify_channel === "both"
        ? "🔔 ربات + اپ"
        : "🤖 فقط ربات";
      const lines: string[] = [
        `👤 <b>پروفایل کاربر ربات</b>`,
        `〰️〰️〰️〰️〰️〰️〰️〰️〰️〰️`,
        `• نام: <b>${escapeHtml(fullName)}</b>`,
        `• نام کاربری: ${username ? `@${escapeHtml(username)}` : "ندارد"}`,
        `• شناسه عددی: <code>${targetId}</code>`,
        `• لینک پروفایل تلگرام: <a href="tg://user?id=${targetId}">مشاهده پروفایل در تلگرام</a>`,
        ...(tgChat?.bio ? [`• بیو (Bio): <i>${escapeHtml(tgChat.bio)}</i>`] : []),
        ``,
        `⚙️ <b>وضعیت در ربات:</b>`,
        `• وضعیت: ${dbUser?.is_active ? "🟢 فعال" : "🔴 غیرفعال / بلاک"}`,
        `• منطقه زمانی: <code>${escapeHtml(dbUser?.timezone ?? "Asia/Tehran")}</code>`,
        `• محل دریافت اعلان: ${notifyLabel}`,
        `• گزارش قیمت ساعتی: ${dbUser?.price_enabled ? `🟢 (${dbUser.price_symbols.length} نماد)` : "🔴 خاموش"}`,
        `• سشن معاملاتی: ${dbUser?.session_enabled ? `🟢 (${escapeHtml(dbUser.session_name)})` : "🔴 خاموش"}`,
      ];
      const kb: Array<Array<{ text: string; url?: string; callback_data?: string; style?: "primary" | "success" | "danger" }>> = [];
      if (username) {
        kb.push([{ text: `💬 باز کردن چت @${username}`, url: `https://t.me/${username}`, style: "success" }]);
      }
      kb.push([
        { text: "👥 بازگشت به لیست کاربران", callback_data: "admin:users:0", style: "primary" },
        { text: "🛠 پنل ادمین", callback_data: "admin:menu", style: "primary" },
      ]);
      const caption = lines.join("\n");
      if (photoFileId) {
        await sendPhoto(chatId, photoFileId, caption, kb).catch(async () => {
          await sendMessage(chatId, caption, kb);
        });
      } else {
        await sendMessage(chatId, caption, kb);
      }
      return;
    }

    if (data === "admin:ask_app_upload") {
      const prev = await getLatestAppRelease().catch(() => null);
      await answerCallbackQuery(cq.id);
      await sendMessage(
        chatId,
        [
          `📦 <b>بروزرسانی اپلیکیشن اندروید (انتشار نسخه جدید)</b>`,
          ``,
          `• نسخه فعلی ثبت‌شده: <b>${escapeHtml(prev?.version_name || "1.0.4")}</b> (کد نسخه: <code>${prev?.version_code ?? 5}</code>)`,
          ``,
          `برای انتشار آپدیت جدید، کافیست فایل <code>.apk</code> جدید را همین الان در این چت بفرستید و در کپشن آن شماره نسخه و توضیحات تغییرات را بنویسید، مثلاً:`,
          `<blockquote><code>1.0.5 - بهبود سرعت و امکانات جدید</code></blockquote>`,
          ``,
          `✨ بلافاصله پس از ارسال، فایل جدید در <code>/app</code> جایگزین می‌شود و برای کاربران نسخه‌های قبلی داخل خود اپلیکیشن پیام <b>«نسخه جدید منتشر شد»</b> نمایش داده می‌شود.`,
        ].join("\n"),
        [[{ text: "🔙 بازگشت به پنل ادمین", callback_data: "admin:menu", style: "primary" }]],
      );
      return;
    }

    if (data === "admin:quiet") {
      await answerCallbackQuery(cq.id);
      const ch = await getChannelSchedule("@TimePrice7");
      const view = renderAdminQuietView(ch);
      if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
      else await sendMessage(chatId, view.text, view.keyboard);
      return;
    }

    if (data === "admin:quiet:toggle") {
      const ch = await getChannelSchedule("@TimePrice7");
      const nextQuiet = !(ch?.quiet_enabled ?? false);
      await updateChannelSchedule("@TimePrice7", { quiet_enabled: nextQuiet });
      await answerCallbackQuery(cq.id, nextQuiet ? "ساعات سکوت فعال شد 🔕" : "ساعات سکوت غیرفعال شد 🔔");
      const updatedCh = await getChannelSchedule("@TimePrice7");
      const view = renderAdminQuietView(updatedCh);
      if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
      return;
    }

    if (data === "admin:quiet:scope:channel" || data === "admin:quiet:scope:all") {
      const scope = data.endsWith(":all") ? "all" : "channel";
      await updateChannelSchedule("@TimePrice7", { quiet_scope: scope });
      await answerCallbackQuery(
        cq.id,
        scope === "all" ? "محدوده سکوت: کل ربات + کانال 🤖📢" : "محدوده سکوت: فقط کانال 📢",
      );
      const updatedCh = await getChannelSchedule("@TimePrice7");
      const view = renderAdminQuietView(updatedCh);
      if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
      return;
    }

    if (data.startsWith("admin:quiet:preset:")) {
      const range = data.slice("admin:quiet:preset:".length);
      const [startStr, endStr] = range.split("-");
      if (startStr && endStr) {
        await updateChannelSchedule("@TimePrice7", {
          quiet_enabled: true,
          quiet_start: startStr,
          quiet_end: endStr,
        });
        await answerCallbackQuery(cq.id, `ساعات سکوت روی ${startStr}-${endStr} فعال شد 🔕`);
        const updatedCh = await getChannelSchedule("@TimePrice7");
        const view = renderAdminQuietView(updatedCh);
        if (messageId) await editMessageText(chatId, messageId, view.text, view.keyboard);
      }
      return;
    }

    if (data === "admin:quiet:ask") {
      await updateUser(chatId, {
        ui_state: {
          range_start: user.ui_state?.range_start,
          range_end: user.ui_state?.range_end,
          awaiting: "admin_quiet_range",
        },
      });
      await answerCallbackQuery(cq.id);
      await sendMessage(
        chatId,
        "🔕 لطفاً بازه ساعات عدم ارسال پیام را به وقت تهران ارسال کنید:\nمثال: <code>00:00-07:00</code> یا <code>23:30 تا 06:30</code>",
        [[{ text: "❌ انصراف", callback_data: "admin:quiet", style: "danger" }]],
      );
      return;
    }

    if (data === "admin:ch:ask_post") {
      await updateUser(chatId, {
        ui_state: {
          range_start: user.ui_state?.range_start,
          range_end: user.ui_state?.range_end,
          awaiting: "admin_channel_post_text",
        },
      });
      await answerCallbackQuery(cq.id);
      await sendMessage(
        chatId,
        "📝 متن پست دلخواه برای ارسال مستقیم در کانال <b>@TimePrice7</b> را بفرستید (پشتیبانی از تگ‌های HTML مثل <code>&lt;b&gt;</code>):",
        [[{ text: "❌ انصراف", callback_data: "admin:menu", style: "danger" }]],
      );
      return;
    }

    if (data === "admin:ask_broadcast") {
      await updateUser(chatId, {
        ui_state: {
          range_start: user.ui_state?.range_start,
          range_end: user.ui_state?.range_end,
          awaiting: "admin_broadcast_text",
        },
      });
      await answerCallbackQuery(cq.id);
      await sendMessage(
        chatId,
        "📣 متن پیام همگانی برای کاربران فعال ربات را بفرستید (ابتدا پیش‌نمایش و تأیید گرفته می‌شود):",
        [[{ text: "❌ انصراف", callback_data: "admin:menu", style: "danger" }]],
      );
      return;
    }

    if (data === "admin:broadcast:confirm") {
      const msgText = user.ui_state?.pending_broadcast_text?.trim();
      user = await updateUser(chatId, {
        ui_state: {
          range_start: user.ui_state?.range_start,
          range_end: user.ui_state?.range_end,
        },
      });
      if (!msgText) {
        await answerCallbackQuery(cq.id, "متن پیامی برای ارسال یافت نشد ⚠️", true);
        return;
      }
      await answerCallbackQuery(cq.id, "در حال ارسال همگانی... 📣");
      const allUsers = await getActiveUsers();
      let sentOk = 0;
      let sentFail = 0;
      for (const u of allUsers) {
        try {
          await sendMessage(u.chat_id, msgText);
          sentOk++;
        } catch {
          sentFail++;
        }
      }
      await sendMessage(
        chatId,
        `✅ ارسال همگانی به پایان رسید.\n• موفق: <b>${sentOk}</b>\n• ناموفق: <b>${sentFail}</b>`,
      );
      return;
    }
  }

  await answerCallbackQuery(cq.id);
}

async function handleChatJoinRequest(reqData: {
  chat?: { id?: number; title?: string; username?: string };
  from?: { id?: number; first_name?: string; last_name?: string; username?: string };
}): Promise<void> {
  const joinChatId = reqData.chat?.id;
  const userId = reqData.from?.id;
  if (!joinChatId || !userId) return;

  try {
    await approveChatJoinRequest(joinChatId, userId);
  } catch (err) {
    console.warn("approveChatJoinRequest warning:", err);
  }

  const fullName = [reqData.from?.first_name, reqData.from?.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();
  const displayName = escapeHtml(fullName || reqData.from?.username || "دوست");
  const channelTitle = escapeHtml(reqData.chat?.title || "قیمت لحظه‌ای | طلا، ارز");
  const channelUrl = reqData.chat?.username
    ? `https://t.me/${reqData.chat.username}`
    : "https://t.me/TimePrice7";

  const welcomeMsg = [
    `سلام <b>${displayName}</b> عزیز! 👋`,
    `به کانال <b>${channelTitle}</b> خوش آمدید ✨`,
    ``,
    `⏱ در این کانال نرخ لحظه‌ای رمزارزها، طلا، سکه و دلار هر ۱۰ دقیقه به‌صورت منظم منتشر می‌شود.`,
    `🤖 از دکمه‌های زیر می‌توانید وارد کانال شوید یا ربات تقویم اقتصادی و هشدار قیمت را فعال کنید:`,
  ].join("\n");

  try {
    await sendMessage(userId, welcomeMsg, [
      [{ text: `📢 ورود به کانال ${reqData.chat?.title || "قیمت لحظه‌ای | طلا، ارز"}`, url: channelUrl, style: "primary" }],
      [{ text: "🤖 شروع کار با ربات تقویم و هشدار قیمت", callback_data: "nav:dashboard", style: "success" }],
    ]);
  } catch (err) {
    console.warn("Join request welcome DM warning:", err);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "GET") {
    return new Response(JSON.stringify({ ok: true, service: "telegram-webhook" }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const expectedSecret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET");
  if (expectedSecret) {
    const got = req.headers.get("x-telegram-bot-api-secret-token");
    if (got !== expectedSecret) {
      return new Response("Forbidden", { status: 403 });
    }
  }

  try {
    const update = await req.json();
    if (update.inline_query) {
      await handleInlineQuery(update.inline_query);
    } else if (update.message) {
      await handleTextMessage(update.message);
    } else if (update.callback_query) {
      await handleCallbackQuery(update.callback_query);
    } else if (update.chat_join_request) {
      await handleChatJoinRequest(update.chat_join_request);
    }
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("Webhook error:", err);
    return new Response(JSON.stringify({ ok: false, error: String(err) }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
});
