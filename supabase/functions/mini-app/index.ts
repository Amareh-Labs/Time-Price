import {
  buildUserMiniAppUrl,
  signMiniAppToken,
  verifyMiniAppToken,
} from "../_shared/auth.ts";
import {
  createPriceTargetAlert,
  deletePriceTargetAlert,
  ensureRangeSynced,
  getLatestAppRelease,
  getOrCreateUser,
  getOrRegisterAppDevice,
  getPriceTargetAlerts,
  getSyncState,
  listAppNotifications,
  markAppNotificationsRead,
  queryEventsInRange,
  redeemAppLinkCode,
  syncCalendarIfNeeded,
  unlinkAppDevice,
  updateUser,
} from "../_shared/db.ts";
import { editMessageText, sendLongMessage } from "../_shared/telegram.ts";
import {
  addCalendarDays,
  convertWindowToUserTz,
  getLocalDayRangeUtc,
  getLocalParts,
  localDateTimeToUtc,
  normalizeTimezoneInput,
  parseReminderMinutes,
  parseSessionNotifyMinutes,
  parseTimeInputHHMM,
} from "../_shared/timezone.ts";
import {
  ASSET_BY_ID,
  fetchMarketQuotesCached,
  MARKET_CATALOG,
} from "../_shared/prices.ts";
import { dispatchUserPriceMessage } from "../_shared/price_dispatch.ts";
import {
  ALL_CURRENCIES,
  ALL_IMPACTS,
  BotUser,
  CalendarMode,
  ImpactLevel,
  PriceNotifyMode,
  SESSION_PRESETS,
} from "../_shared/types.ts";
import {
  formatDailySummaryBlocks,
  renderDashboard,
  sortEvents,
} from "../_shared/ui.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, X-Telegram-Init-Data, X-Mini-App-Auth",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

function jsonRes(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: CORS_HEADERS });
}

async function hmacSha256(keyBytes: Uint8Array, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return new Uint8Array(sig);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface VerifiedTgUser {
  id: number;
  username?: string;
  first_name?: string;
}

async function verifyTelegramInitData(initData: string): Promise<VerifiedTgUser | null> {
  const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!botToken || !initData) return null;

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;

  const authDate = Number(params.get("auth_date") ?? "0");
  if (!Number.isFinite(authDate) || Math.abs(Date.now() / 1000 - authDate) > 86_400) {
    return null;
  }

  const pairs: string[] = [];
  for (const [k, v] of params.entries()) {
    if (k !== "hash") pairs.push(`${k}=${v}`);
  }
  pairs.sort();
  const dataCheckString = pairs.join("\n");

  const secretKey = await hmacSha256(new TextEncoder().encode("WebAppData"), botToken);
  const computed = toHex(await hmacSha256(secretKey, dataCheckString));
  if (computed !== hash.toLowerCase()) return null;

  const userJson = params.get("user");
  if (!userJson) return null;
  const user = JSON.parse(userJson) as VerifiedTgUser;
  return typeof user.id === "number" ? user : null;
}

function getLocalWeekday(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

function getBounds(
  mode: CalendarMode,
  tz: string,
  customStart?: string,
  customEnd?: string,
): { startDate: string; endDate: string; startIso: string; endIso: string } {
  const now = new Date();
  const todayStr = getLocalParts(now, tz).dateStr;

  if (mode === "today") {
    const r = getLocalDayRangeUtc(todayStr, tz);
    return { startDate: todayStr, endDate: todayStr, ...r };
  }
  if (mode === "tomorrow") {
    const d = addCalendarDays(todayStr, 1);
    const r = getLocalDayRangeUtc(d, tz);
    return { startDate: d, endDate: d, ...r };
  }
  if (mode === "yesterday") {
    const d = addCalendarDays(todayStr, -1);
    const r = getLocalDayRangeUtc(d, tz);
    return { startDate: d, endDate: d, ...r };
  }
  if (mode === "week") {
    const dow = getLocalWeekday(todayStr);
    const sun = addCalendarDays(todayStr, -dow);
    const sat = addCalendarDays(sun, 6);
    return {
      startDate: sun,
      endDate: sat,
      startIso: getLocalDayRangeUtc(sun, tz).startIso,
      endIso: getLocalDayRangeUtc(sat, tz).endIso,
    };
  }
  if (mode === "nextweek") {
    const dow = getLocalWeekday(todayStr);
    const sun = addCalendarDays(todayStr, 7 - dow);
    const sat = addCalendarDays(sun, 6);
    return {
      startDate: sun,
      endDate: sat,
      startIso: getLocalDayRangeUtc(sun, tz).startIso,
      endIso: getLocalDayRangeUtc(sat, tz).endIso,
    };
  }
  if (mode === "range" && customStart && customEnd) {
    const s = customStart <= customEnd ? customStart : customEnd;
    const e = customStart <= customEnd ? customEnd : customStart;
    return {
      startDate: s,
      endDate: e,
      startIso: getLocalDayRangeUtc(s, tz).startIso,
      endIso: getLocalDayRangeUtc(e, tz).endIso,
    };
  }
  const endDate = addCalendarDays(todayStr, 7);
  return {
    startDate: todayStr,
    endDate,
    startIso: now.toISOString(),
    endIso: new Date(now.getTime() + 7 * 86_400_000).toISOString(),
  };
}

function computeSessionRuntime(user: BotUser) {
  const now = new Date();
  const nowMs = now.getTime();
  const localNow = getLocalParts(now, user.timezone);
  const isOvernight = user.session_end <= user.session_start;
  let isActiveNow = false;
  let nextTransitionLabel = "";
  let minutesToTransition: number | null = null;

  for (const offset of [-1, 0, 1]) {
    const d = addCalendarDays(localNow.dateStr, offset);
    if (!user.session_days.includes(getLocalWeekday(d))) continue;
    const startMs = localDateTimeToUtc(d, user.session_start, user.timezone).getTime();
    const endDate = isOvernight ? addCalendarDays(d, 1) : d;
    const endMs = localDateTimeToUtc(endDate, user.session_end, user.timezone).getTime();

    if (nowMs >= startMs && nowMs < endMs) {
      isActiveNow = true;
      minutesToTransition = Math.max(0, Math.round((endMs - nowMs) / 60_000));
      nextTransitionLabel = "تا پایان سشن";
      break;
    }
    if (startMs > nowMs && minutesToTransition === null) {
      minutesToTransition = Math.round((startMs - nowMs) / 60_000);
      nextTransitionLabel = "تا شروع سشن";
    }
  }

  return { isActiveNow, minutesToTransition, nextTransitionLabel };
}

async function refreshTelegramDashboard(user: BotUser): Promise<void> {
  if (user.chat_id <= 0 || !user.dashboard_message_id) return;
  try {
    const now = new Date();
    const todayStr = getLocalParts(now, user.timezone).dateStr;
    const { startIso, endIso } = getLocalDayRangeUtc(todayStr, user.timezone);
    const weekEndIso = new Date(now.getTime() + 7 * 86_400_000).toISOString();
    const [syncState, todayEvents, upcomingEvents] = await Promise.all([
      getSyncState(),
      queryEventsInRange(startIso, endIso, user.currencies, user.impacts),
      queryEventsInRange(now.toISOString(), weekEndIso, user.currencies, user.impacts),
    ]);
    const nextEvent = sortEvents(upcomingEvents).filter((e) => !e.is_time_masked)[0] ?? null;
    const baseMiniUrl = Deno.env.get("MINI_APP_URL")?.trim();
    const userMiniUrl = baseMiniUrl
      ? buildUserMiniAppUrl(baseMiniUrl, await signMiniAppToken(user.chat_id))
      : undefined;
    const view = renderDashboard(user, syncState, todayEvents, nextEvent, userMiniUrl);
    await editMessageText(user.chat_id, user.dashboard_message_id, view.text, view.keyboard);
  } catch (err) {
    console.warn("Non-fatal dashboard refresh error:", err);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  try {
    const url = new URL(req.url);
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const initData = req.headers.get("x-telegram-init-data") ??
      url.searchParams.get("initData") ??
      (typeof body.initData === "string" ? body.initData : "");
    const authToken = req.headers.get("x-mini-app-auth") ??
      url.searchParams.get("auth") ??
      (typeof body.auth === "string" ? body.auth : "");

    let verified = await verifyTelegramInitData(initData);
    if (!verified && authToken) {
      const chatIdFromToken = await verifyMiniAppToken(authToken);
      if (chatIdFromToken !== null) {
        verified = { id: chatIdFromToken };
      }
    }

    const action = url.searchParams.get("action") ?? body.action ?? "bootstrap";

    // Standalone Android App authentication endpoints (guest device or 1-time bot link code)
    if (action === "device_auth" && req.method === "POST") {
      const deviceId = typeof body.device_id === "string" ? body.device_id.trim() : "";
      if (deviceId.length < 12) {
        return jsonRes({ ok: false, error: "شناسه دستگاه معتبر نیست" }, 400);
      }
      const platform = typeof body.platform === "string" ? body.platform.slice(0, 24) : "android";
      const reg = await getOrRegisterAppDevice(deviceId, platform);
      const token = await signMiniAppToken(reg.chat_id, 365 * 86_400);
      return jsonRes({
        ok: true,
        authToken: token,
        linkedTelegram: reg.is_telegram_linked,
      });
    }

    if (action === "link_bot_code" && req.method === "POST") {
      const rawCode = typeof body.code === "string" ? body.code : "";
      const deviceId = typeof body.device_id === "string" ? body.device_id : undefined;
      const redeemed = await redeemAppLinkCode(rawCode, deviceId);
      if (!redeemed.ok) {
        return jsonRes({ ok: false, error: redeemed.error }, 400);
      }
      const linkedUser = await getOrCreateUser(redeemed.chat_id);
      const [token, priceAlerts] = await Promise.all([
        signMiniAppToken(redeemed.chat_id, 365 * 86_400),
        getPriceTargetAlerts(redeemed.chat_id, true).catch(() => []),
      ]);
      return jsonRes({
        ok: true,
        authToken: token,
        linkedTelegram: true,
        user: linkedUser,
        priceAlerts,
      });
    }

    // Allow read-only preview of public calendar/prices only when opened outside Telegram with no valid auth
    if (!verified) {
      if (req.method === "GET" && (action === "bootstrap" || action === "events" || action === "prices")) {
        if (action === "prices") {
          const quotes = await fetchMarketQuotesCached().catch(() => []);
          return jsonRes({ ok: true, readonly: true, quotes, catalog: MARKET_CATALOG });
        }
        const tz = normalizeTimezoneInput(url.searchParams.get("tz") ?? "Asia/Tehran") ?? "Asia/Tehran";
        const mode = (url.searchParams.get("mode") ?? "today") as CalendarMode;
        const b = getBounds(
          mode,
          tz,
          url.searchParams.get("start") ?? undefined,
          url.searchParams.get("end") ?? undefined,
        );
        await ensureRangeSynced(b.startDate, b.endDate);
        const [events, syncState, quotes] = await Promise.all([
          queryEventsInRange(b.startIso, b.endIso),
          getSyncState(),
          action === "bootstrap" ? fetchMarketQuotesCached().catch(() => []) : Promise.resolve(undefined),
        ]);
        return jsonRes({
          ok: true,
          readonly: true,
          syncState,
          events,
          quotes,
          catalog: MARKET_CATALOG,
          range: { start: b.startDate, end: b.endDate },
          serverNowIso: new Date().toISOString(),
          presets: SESSION_PRESETS,
        });
      }
      return jsonRes({ ok: false, error: "Unauthorized Telegram session" }, 401);
    }

    let user = await getOrCreateUser(
      verified.id,
      verified.username,
      verified.first_name,
    );

    if (action === "sync") {
      const sync = await syncCalendarIfNeeded(true);
      const syncState = await getSyncState();
      return jsonRes({ ok: true, sync, syncState });
    }

    if (action === "unlink_bot" && req.method === "POST") {
      const deviceId = typeof body.device_id === "string" ? body.device_id.trim() : "";
      if (deviceId.length < 12) {
        return jsonRes({ ok: false, error: "شناسه دستگاه معتبر نیست" }, 400);
      }
      const { chat_id: guestChatId } = await unlinkAppDevice(deviceId);
      const token = await signMiniAppToken(guestChatId, 365 * 86_400);
      const guestUser = await getOrCreateUser(guestChatId, "__app_guest__", "کاربر اپلیکیشن");
      return jsonRes({
        ok: true,
        authToken: token,
        linkedTelegram: false,
        user: guestUser,
        priceAlerts: [],
      });
    }

    if (action === "send_daily_now" && req.method === "POST") {
      if (user.chat_id <= 0) {
        return jsonRes({ ok: false, error: "برای دریافت پیام در تلگرام، ابتدا اپلیکیشن را با کد ربات متصل کنید" }, 400);
      }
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
      return jsonRes({ ok: true });
    }

    if (action === "save_settings" && req.method === "POST") {
      const patch: Partial<BotUser> = {};
      if (Array.isArray(body.currencies)) {
        const set = new Set(body.currencies.map(String));
        patch.currencies = ALL_CURRENCIES.filter((c) => set.has(c));
      }
      if (Array.isArray(body.impacts)) {
        const set = new Set(body.impacts.map(String));
        patch.impacts = ALL_IMPACTS.filter((i) => set.has(i)) as ImpactLevel[];
      }
      if (typeof body.daily_enabled === "boolean") {
        patch.daily_enabled = body.daily_enabled;
      }
      if (typeof body.daily_time === "string") {
        const t = parseTimeInputHHMM(body.daily_time);
        if (t) {
          patch.daily_time = t;
          patch.last_daily_sent_date = null;
        }
      }
      if (typeof body.reminder_enabled === "boolean") {
        patch.reminder_enabled = body.reminder_enabled;
      }
      if (typeof body.actual_alerts_enabled === "boolean") {
        patch.actual_alerts_enabled = body.actual_alerts_enabled;
      }
      if (body.reminder_minutes !== undefined) {
        const m = parseReminderMinutes(String(body.reminder_minutes));
        if (m !== null) patch.reminder_minutes = m;
      }
      if (typeof body.timezone === "string") {
        const tz = normalizeTimezoneInput(body.timezone);
        if (tz) patch.timezone = tz;
      }
      if (body.notify_channel === "bot" || body.notify_channel === "app" || body.notify_channel === "both") {
        patch.notify_channel = body.notify_channel;
      }
      user = await updateUser(user.chat_id, patch);
      await refreshTelegramDashboard(user);
      return jsonRes({ ok: true, user });
    }

    if (action === "save_session" && req.method === "POST") {
      const patch: Partial<BotUser> = {};
      if (typeof body.preset_id === "string") {
        const preset = SESSION_PRESETS.find((p) => p.id === body.preset_id);
        if (preset) {
          const conv = convertWindowToUserTz(preset.start, preset.end, preset.tz, user.timezone);
          patch.session_name = preset.name;
          patch.session_start = conv.start;
          patch.session_end = conv.end;
          patch.session_enabled = true;
        }
      }
      if (typeof body.session_enabled === "boolean") patch.session_enabled = body.session_enabled;
      if (typeof body.session_name === "string" && body.session_name.trim()) {
        patch.session_name = body.session_name.trim().slice(0, 40);
      }
      if (typeof body.session_start === "string") {
        const t = parseTimeInputHHMM(body.session_start);
        if (t) patch.session_start = t;
      }
      if (typeof body.session_end === "string") {
        const t = parseTimeInputHHMM(body.session_end);
        if (t) patch.session_end = t;
      }
      if (body.session_pre_start_min !== undefined) {
        const m = parseSessionNotifyMinutes(String(body.session_pre_start_min));
        if (m !== null) patch.session_pre_start_min = m;
      }
      if (body.session_pre_end_min !== undefined) {
        const m = parseSessionNotifyMinutes(String(body.session_pre_end_min));
        if (m !== null) patch.session_pre_end_min = m;
      }
      if (Array.isArray(body.session_days)) {
        patch.session_days = body.session_days
          .map(Number)
          .filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6);
      }
      user = await updateUser(user.chat_id, patch);
      await refreshTelegramDashboard(user);
      return jsonRes({ ok: true, user, sessionRuntime: computeSessionRuntime(user) });
    }

    if (action === "prices") {
      const quotes = await fetchMarketQuotesCached().catch(() => []);
      return jsonRes({ ok: true, quotes, catalog: MARKET_CATALOG });
    }

    if (action === "save_price_settings" && req.method === "POST") {
      const patch: Partial<BotUser> = {};
      if (typeof body.price_enabled === "boolean") patch.price_enabled = body.price_enabled;
      if (body.price_interval_hours !== undefined) {
        const h = Number(body.price_interval_hours);
        if (Number.isInteger(h) && h >= 1 && h <= 24) patch.price_interval_hours = h;
      }
      if (Array.isArray(body.price_symbols)) {
        const validSet = new Set(MARKET_CATALOG.map((a) => a.id));
        const seen = new Set<string>();
        patch.price_symbols = body.price_symbols
          .map(String)
          .filter((id: string) => validSet.has(id) && !seen.has(id) && Boolean(seen.add(id)));
      }
      if (body.price_notify_mode === "replace" || body.price_notify_mode === "edit") {
        patch.price_notify_mode = body.price_notify_mode as PriceNotifyMode;
      }
      user = await updateUser(user.chat_id, patch);
      await refreshTelegramDashboard(user);
      return jsonRes({ ok: true, user });
    }

    if (action === "send_prices_now" && req.method === "POST") {
      if (user.chat_id <= 0) {
        return jsonRes({ ok: false, error: "برای ارسال در تلگرام، ابتدا حساب را با کد ربات متصل کنید" }, 400);
      }
      const sent = await dispatchUserPriceMessage(user, undefined, false);
      return jsonRes({ ok: sent });
    }

    if (action === "list_price_alerts") {
      const priceAlerts = await getPriceTargetAlerts(user.chat_id, true);
      return jsonRes({ ok: true, priceAlerts });
    }

    if (action === "create_price_alert" && req.method === "POST") {
      const symbolId = typeof body.symbol_id === "string" ? body.symbol_id : "";
      const condition = body.condition === "below" ? "below" : body.condition === "above" ? "above" : null;
      const rawTarget = Number(body.target_price);
      const asset = ASSET_BY_ID.get(symbolId);
      if (!asset || !condition || !Number.isFinite(rawTarget) || rawTarget <= 0) {
        return jsonRes({ ok: false, error: "پارامترهای هشدار قیمت معتبر نیست" }, 400);
      }
      const storedTarget = asset.unit === "ریال" ? rawTarget * 10 : rawTarget;
      await createPriceTargetAlert(user.chat_id, symbolId, condition, storedTarget);
      const priceAlerts = await getPriceTargetAlerts(user.chat_id, true);
      return jsonRes({ ok: true, priceAlerts });
    }

    if (action === "delete_price_alert" && req.method === "POST") {
      const alertId = Number(body.alert_id);
      if (!Number.isInteger(alertId) || alertId <= 0) {
        return jsonRes({ ok: false, error: "شناسه هشدار معتبر نیست" }, 400);
      }
      await deletePriceTargetAlert(user.chat_id, alertId);
      const priceAlerts = await getPriceTargetAlerts(user.chat_id, true);
      return jsonRes({ ok: true, priceAlerts });
    }

    if (action === "poll_notifications") {
      const sinceId = Number(url.searchParams.get("since_id") ?? body.since_id ?? 0) || 0;
      const notifications = await listAppNotifications(user.chat_id, sinceId, 25).catch(() => []);
      const unreadCount = notifications.filter((n) => !n.is_read).length;
      return jsonRes({ ok: true, notifications, unreadCount });
    }

    if (action === "mark_notifications_read" && req.method === "POST") {
      await markAppNotificationsRead(user.chat_id).catch(() => {});
      return jsonRes({ ok: true });
    }

    // Default: bootstrap / events
    const mode = (url.searchParams.get("mode") ?? body.mode ?? "today") as CalendarMode;
    const b = getBounds(
      mode,
      user.timezone,
      url.searchParams.get("start") ?? body.start,
      url.searchParams.get("end") ?? body.end,
    );
    await ensureRangeSynced(b.startDate, b.endDate);
    const [events, syncState, quotes, priceAlerts, appRelease, appNotifications] = await Promise.all([
      queryEventsInRange(b.startIso, b.endIso),
      getSyncState(),
      action === "bootstrap" ? fetchMarketQuotesCached().catch(() => []) : Promise.resolve(undefined),
      action === "bootstrap" ? getPriceTargetAlerts(user.chat_id, true).catch(() => []) : Promise.resolve(undefined),
      action === "bootstrap" ? getLatestAppRelease().catch(() => null) : Promise.resolve(undefined),
      action === "bootstrap" ? listAppNotifications(user.chat_id, 0, 25).catch(() => []) : Promise.resolve(undefined),
    ]);

    return jsonRes({
      ok: true,
      readonly: false,
      linkedTelegram: user.chat_id > 0,
      telegramUsername: user.chat_id > 0 ? user.username : null,
      appRelease,
      appNotifications,
      user,
      syncState,
      events,
      quotes,
      priceAlerts,
      catalog: MARKET_CATALOG,
      range: { start: b.startDate, end: b.endDate },
      sessionRuntime: computeSessionRuntime(user),
      serverNowIso: new Date().toISOString(),
      presets: SESSION_PRESETS,
    });
  } catch (err) {
    return jsonRes({ ok: false, error: String(err) }, 500);
  }
});
