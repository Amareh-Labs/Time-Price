import {
  AppRelease,
  BotUser,
  EconomicEvent,
  ImpactLevel,
  PriceTargetAlert,
  PriceTargetCondition,
  SyncState,
} from "./types.ts";
import {
  fetchForexFactoryCalendar,
  fetchForexFactoryWeeks,
  FetchWeekResult,
  getWeekKeysCoveringRange,
} from "./forexfactory.ts";

function getEnv(name: string): string {
  const val = Deno.env.get(name);
  if (!val) throw new Error(`Missing environment variable: ${name}`);
  return val;
}

function restHeaders(extra?: Record<string, string>): HeadersInit {
  const key = getEnv("SUPABASE_SERVICE_ROLE_KEY");
  return {
    "apikey": key,
    "Authorization": `Bearer ${key}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

function restUrl(path: string): string {
  return `${getEnv("SUPABASE_URL")}/rest/v1/${path}`;
}

async function pgFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(restUrl(path), {
    ...init,
    headers: restHeaders(init?.headers as Record<string, string> | undefined),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Supabase REST ${res.status} on ${path}: ${txt}`);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

export async function getOrCreateUser(
  chatId: number,
  username?: string | null,
  firstName?: string | null,
): Promise<BotUser> {
  const rows = await pgFetch<BotUser[]>(
    `bot_users?chat_id=eq.${chatId}&select=*`,
    { method: "GET" },
  );
  if (rows.length > 0) {
    const user = rows[0];
    if (
      !user.is_active ||
      user.username !== (username ?? null) ||
      user.first_name !== (firstName ?? null)
    ) {
      const updated = await pgFetch<BotUser[]>(
        `bot_users?chat_id=eq.${chatId}`,
        {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            username: username ?? user.username,
            first_name: firstName ?? user.first_name,
            is_active: true,
          }),
        },
      );
      return updated[0] ?? user;
    }
    return user;
  }

  const inserted = await pgFetch<BotUser[]>("bot_users", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      chat_id: chatId,
      username: username ?? null,
      first_name: firstName ?? null,
    }),
  });
  return inserted[0];
}

export async function updateUser(
  chatId: number,
  patch: Partial<BotUser>,
): Promise<BotUser> {
  const updated = await pgFetch<BotUser[]>(
    `bot_users?chat_id=eq.${chatId}`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(patch),
    },
  );
  return updated[0];
}

export async function getActiveUsers(): Promise<BotUser[]> {
  return await pgFetch<BotUser[]>(
    "bot_users?is_active=eq.true&select=*",
    { method: "GET" },
  );
}

export async function getSyncState(): Promise<SyncState> {
  const rows = await pgFetch<SyncState[]>(
    "calendar_sync_state?id=eq.1&select=*",
    { method: "GET" },
  );
  return rows[0] ?? {
    id: 1,
    last_sync_at: null,
    last_success_at: null,
    last_source: null,
    last_error: null,
    events_count: 0,
    rate_limited_until: null,
  };
}

async function updateSyncState(patch: Partial<SyncState>): Promise<void> {
  await pgFetch("calendar_sync_state?id=eq.1", {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

async function upsertAndPruneEvents(result: FetchWeekResult): Promise<number> {
  if (result.events.length === 0) return 0;

  let eventsToUpsert = result.events;

  if (result.source === "faireconomy_json" && result.weekKeys.length > 0) {
    const weekFilter = result.weekKeys.map((w) => `"${w}"`).join(",");
    const existing = await pgFetch<EconomicEvent[]>(
      `economic_events?week_key=in.(${encodeURIComponent(weekFilter)})&select=*`,
      { method: "GET" },
    );
    const byKey = new Map(existing.map((e) => [e.event_key, e]));
    eventsToUpsert = result.events.map((ev) => {
      const prev = byKey.get(ev.event_key);
      if (!prev) return ev;
      return {
        ...ev,
        ff_event_id: prev.ff_event_id ?? ev.ff_event_id,
        actual: prev.actual || ev.actual,
        revision: prev.revision || ev.revision,
        actual_better_worse: prev.actual_better_worse || ev.actual_better_worse,
        ff_url: prev.ff_url || ev.ff_url,
        time_label: prev.source === "forexfactory_html" && prev.time_label
          ? prev.time_label
          : ev.time_label,
        is_time_masked: prev.source === "forexfactory_html"
          ? prev.is_time_masked
          : ev.is_time_masked,
      };
    });
  }

  // Upsert in chunks of 100
  for (let i = 0; i < eventsToUpsert.length; i += 100) {
    const chunk = eventsToUpsert.slice(i, i + 100);
    await pgFetch("economic_events?on_conflict=event_key", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify(chunk),
    });
  }

  // Prune any stale/deleted events from the synced week(s)
  if (result.weekKeys.length > 0) {
    const weekFilter = result.weekKeys.map((w) => `"${w}"`).join(",");
    const currentKeys = new Set(eventsToUpsert.map((e) => e.event_key));
    const storedInWeeks = await pgFetch<Array<{ event_key: string }>>(
      `economic_events?week_key=in.(${encodeURIComponent(weekFilter)})&select=event_key`,
      { method: "GET" },
    );
    const staleKeys = storedInWeeks
      .map((r) => r.event_key)
      .filter((k) => !currentKeys.has(k));

    for (let i = 0; i < staleKeys.length; i += 50) {
      const batch = staleKeys.slice(i, i + 50).map((k) => `"${k}"`).join(",");
      await pgFetch(
        `economic_events?event_key=in.(${encodeURIComponent(batch)})`,
        { method: "DELETE" },
      );
    }
  }

  return eventsToUpsert.length;
}

export async function syncCalendarIfNeeded(force = false): Promise<{
  synced: boolean;
  source?: string;
  count?: number;
  message: string;
}> {
  const state = await getSyncState();
  const nowMs = Date.now();

  if (state.rate_limited_until && Date.parse(state.rate_limited_until) > nowMs) {
    const waitSec = Math.ceil((Date.parse(state.rate_limited_until) - nowMs) / 1000);
    return {
      synced: false,
      message: `محدودیت موقت سایت منبع (${waitSec} ثانیه دیگر)`,
    };
  }

  const minIntervalMs = force ? 60_000 : 15 * 60_000;
  if (
    state.last_success_at &&
    nowMs - Date.parse(state.last_success_at) < minIntervalMs &&
    state.events_count > 0
  ) {
    return {
      synced: false,
      source: state.last_source ?? undefined,
      count: state.events_count,
      message: "داده‌ها به‌تازگی همگام‌سازی شده‌اند",
    };
  }

  const nowIso = new Date(nowMs).toISOString();
  await updateSyncState({ last_sync_at: nowIso });

  try {
    const result = await fetchForexFactoryCalendar();
    if (result.rateLimitedRetryAfterSec) {
      const untilIso = new Date(nowMs + result.rateLimitedRetryAfterSec * 1000).toISOString();
      await updateSyncState({
        rate_limited_until: untilIso,
        last_error: `Rate limited (429) for ${result.rateLimitedRetryAfterSec}s`,
      });
      return {
        synced: false,
        message: "سایت منبع موقتاً محدودیت درخواست دارد؛ از کش استفاده می‌شود",
      };
    }

    const count = await upsertAndPruneEvents(result);
    await updateSyncState({
      last_success_at: nowIso,
      last_source: result.source,
      last_error: null,
      events_count: count,
      rate_limited_until: null,
    });
    return {
      synced: true,
      source: result.source,
      count,
      message: `${count} رویداد اقتصادی دریافت شد`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await updateSyncState({ last_error: msg });
    return {
      synced: false,
      message: `خطا در همگام‌سازی: ${msg}`,
    };
  }
}

export async function queryEventsInRange(
  startIso: string,
  endIso: string,
  currencies?: string[],
  impacts?: ImpactLevel[],
): Promise<EconomicEvent[]> {
  if (currencies && currencies.length === 0) return [];
  if (impacts && impacts.length === 0) return [];

  const params = [
    `event_time_utc=gte.${encodeURIComponent(startIso)}`,
    `event_time_utc=lt.${encodeURIComponent(endIso)}`,
    `order=event_time_utc.asc,impact.asc,currency.asc`,
    `select=*`,
  ];

  if (currencies && currencies.length > 0) {
    // Include 'ALL' global events if any currency is selected, or exact match
    const list = [...new Set([...currencies, "ALL"])].map((c) => `"${c}"`).join(",");
    params.push(`currency=in.(${encodeURIComponent(list)})`);
  }

  if (impacts && impacts.length > 0) {
    const list = impacts.map((i) => `"${i}"`).join(",");
    params.push(`impact=in.(${encodeURIComponent(list)})`);
  }

  return await pgFetch<EconomicEvent[]>(`economic_events?${params.join("&")}`, {
    method: "GET",
  });
}

export async function ensureRangeSynced(
  startDateStr: string,
  endDateStr: string,
  forceRefresh = false,
): Promise<void> {
  const neededWeeks = getWeekKeysCoveringRange(startDateStr, endDateStr);
  if (neededWeeks.length === 0) return;

  let missingWeeks = neededWeeks;
  if (!forceRefresh) {
    const weekFilter = neededWeeks.map((w) => `"${w}"`).join(",");
    const existing = await pgFetch<Array<{ week_key: string }>>(
      `economic_events?week_key=in.(${encodeURIComponent(weekFilter)})&select=week_key`,
      { method: "GET" },
    );
    const haveSet = new Set(existing.map((r) => r.week_key));
    missingWeeks = neededWeeks.filter((w) => !haveSet.has(w));
  }

  if (missingWeeks.length > 0) {
    const res = await fetchForexFactoryWeeks(missingWeeks);
    if (res.events.length > 0) {
      await upsertAndPruneEvents(res);
    }
  }
}

export async function claimReminderOnce(
  chatId: number,
  eventKey: string,
  reminderMinutes: number,
  eventTimeUtc: string,
): Promise<boolean> {
  const res = await fetch(restUrl("sent_reminders?on_conflict=chat_id,event_key,reminder_minutes,event_time_utc"), {
    method: "POST",
    headers: restHeaders({
      Prefer: "resolution=ignore-duplicates,return=representation",
    }),
    body: JSON.stringify({
      chat_id: chatId,
      event_key: eventKey,
      reminder_minutes: reminderMinutes,
      event_time_utc: eventTimeUtc,
    }),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`claimReminderOnce error ${res.status}: ${txt}`);
  }
  const rows = (await res.json()) as Array<{ id: number }>;
  return Array.isArray(rows) && rows.length > 0;
}

export async function claimSessionAlertOnce(
  chatId: number,
  alertKind: "start" | "end",
  sessionDate: string,
  notifyMin: number,
  targetTime: string,
): Promise<boolean> {
  const res = await fetch(
    restUrl(
      "sent_session_alerts?on_conflict=chat_id,alert_kind,session_date,notify_min,target_time",
    ),
    {
      method: "POST",
      headers: restHeaders({
        Prefer: "resolution=ignore-duplicates,return=representation",
      }),
      body: JSON.stringify({
        chat_id: chatId,
        alert_kind: alertKind,
        session_date: sessionDate,
        notify_min: notifyMin,
        target_time: targetTime,
      }),
    },
  );
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`claimSessionAlertOnce error ${res.status}: ${txt}`);
  }
  const rows = (await res.json()) as Array<{ id: number }>;
  return Array.isArray(rows) && rows.length > 0;
}

export interface ChannelSchedule {
  channel_id: string;
  enabled: boolean;
  interval_minutes: number;
  timezone: string;
  replace_previous: boolean;
  last_sent_slot: string | null;
  last_message_id: number | null;
  quiet_enabled?: boolean;
  quiet_start?: string;
  quiet_end?: string;
  quiet_scope?: "channel" | "all";
}

export async function getEnabledChannelSchedules(): Promise<ChannelSchedule[]> {
  return await pgFetch<ChannelSchedule[]>(
    "channel_schedules?enabled=eq.true&select=*",
    { method: "GET" },
  );
}

export async function getChannelSchedule(
  channelId: string,
): Promise<ChannelSchedule | null> {
  const rows = await pgFetch<ChannelSchedule[]>(
    `channel_schedules?channel_id=eq.${encodeURIComponent(channelId)}&select=*`,
    { method: "GET" },
  );
  return rows[0] ?? null;
}

export async function updateChannelSchedule(
  channelId: string,
  patch: Partial<ChannelSchedule>,
): Promise<void> {
  await pgFetch(
    `channel_schedules?channel_id=eq.${encodeURIComponent(channelId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(patch),
    },
  );
}

export async function getMarketQuotesCache(
  cacheKey: string,
): Promise<{ payload: unknown; fetched_at: string } | null> {
  const rows = await pgFetch<Array<{ payload: unknown; fetched_at: string }>>(
    `market_quotes_cache?cache_key=eq.${encodeURIComponent(cacheKey)}&select=payload,fetched_at`,
    { method: "GET" },
  );
  return rows[0] ?? null;
}

export async function setMarketQuotesCache(
  cacheKey: string,
  payload: unknown,
): Promise<void> {
  const res = await fetch(
    restUrl("market_quotes_cache?on_conflict=cache_key"),
    {
      method: "POST",
      headers: restHeaders({
        Prefer: "resolution=merge-duplicates,return=minimal",
      }),
      body: JSON.stringify({
        cache_key: cacheKey,
        payload,
        fetched_at: new Date().toISOString(),
      }),
    },
  );
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`setMarketQuotesCache error ${res.status}: ${txt}`);
  }
}

export async function claimActualAlertOnce(
  chatId: number,
  eventKey: string,
  eventTimeUtc: string,
): Promise<boolean> {
  const res = await fetch(
    restUrl("sent_actual_alerts?on_conflict=chat_id,event_key,event_time_utc"),
    {
      method: "POST",
      headers: restHeaders({
        Prefer: "resolution=ignore-duplicates,return=representation",
      }),
      body: JSON.stringify({
        chat_id: chatId,
        event_key: eventKey,
        event_time_utc: eventTimeUtc,
      }),
    },
  );
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`claimActualAlertOnce error ${res.status}: ${txt}`);
  }
  const rows = (await res.json()) as Array<{ id: number }>;
  return Array.isArray(rows) && rows.length > 0;
}

export async function getPriceTargetAlerts(
  chatId: number,
  activeOnly = true,
): Promise<PriceTargetAlert[]> {
  const filter = activeOnly
    ? `chat_id=eq.${chatId}&is_active=eq.true`
    : `chat_id=eq.${chatId}`;
  return await pgFetch<PriceTargetAlert[]>(
    `price_target_alerts?${filter}&order=created_at.desc&select=*`,
    { method: "GET" },
  );
}

export async function getAllActivePriceTargetAlerts(): Promise<PriceTargetAlert[]> {
  return await pgFetch<PriceTargetAlert[]>(
    "price_target_alerts?is_active=eq.true&select=*",
    { method: "GET" },
  );
}

export async function createPriceTargetAlert(
  chatId: number,
  symbolId: string,
  condition: PriceTargetCondition,
  targetPrice: number,
): Promise<PriceTargetAlert> {
  const rows = await pgFetch<PriceTargetAlert[]>("price_target_alerts", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      chat_id: chatId,
      symbol_id: symbolId,
      condition,
      target_price: targetPrice,
      is_active: true,
    }),
  });
  return rows[0];
}

export async function deletePriceTargetAlert(
  chatId: number,
  alertId: number,
): Promise<void> {
  await pgFetch(
    `price_target_alerts?id=eq.${alertId}&chat_id=eq.${chatId}`,
    { method: "DELETE" },
  );
}

export async function markPriceTargetAlertTriggered(
  alertId: number,
  triggeredPrice: number,
): Promise<boolean> {
  const res = await fetch(
    restUrl(`price_target_alerts?id=eq.${alertId}&is_active=eq.true`),
    {
      method: "PATCH",
      headers: restHeaders({ Prefer: "return=representation" }),
      body: JSON.stringify({
        is_active: false,
        triggered_at: new Date().toISOString(),
        triggered_price: triggeredPrice,
      }),
    },
  );
  if (!res.ok) return false;
  const rows = (await res.json()) as Array<{ id: number }>;
  return Array.isArray(rows) && rows.length > 0;
}

export interface AdminStats {
  totalUsers: number;
  activeUsers: number;
  priceEnabledUsers: number;
  actualEnabledUsers: number;
  activePriceTargets: number;
}

export async function getAdminStats(): Promise<AdminStats> {
  const [users, targets] = await Promise.all([
    pgFetch<Array<{ is_active: boolean; price_enabled: boolean; actual_alerts_enabled: boolean }>>(
      "bot_users?select=is_active,price_enabled,actual_alerts_enabled",
      { method: "GET" },
    ),
    pgFetch<Array<{ id: number }>>(
      "price_target_alerts?is_active=eq.true&select=id",
      { method: "GET" },
    ),
  ]);
  return {
    totalUsers: users.length,
    activeUsers: users.filter((u) => u.is_active).length,
    priceEnabledUsers: users.filter((u) => u.is_active && u.price_enabled).length,
    actualEnabledUsers: users.filter((u) => u.is_active && u.actual_alerts_enabled).length,
    activePriceTargets: targets.length,
  };
}

export async function listTelegramUsers(
  offset = 0,
  limit = 8,
): Promise<{ users: BotUser[]; total: number }> {
  const all = await pgFetch<BotUser[]>(
    "bot_users?chat_id=gt.0&order=created_at.desc&select=*",
    { method: "GET" },
  );
  return {
    users: all.slice(offset, offset + limit),
    total: all.length,
  };
}

export async function getBotUserByChatId(chatId: number): Promise<BotUser | null> {
  const rows = await pgFetch<BotUser[]>(
    `bot_users?chat_id=eq.${chatId}&select=*`,
    { method: "GET" },
  );
  return rows[0] ?? null;
}

interface AppDeviceRow {
  device_id: string;
  linked_chat_id: number;
  platform: string;
}

interface AppLinkCodeRow {
  code: string;
  chat_id: number;
  expires_at: string;
  used_at: string | null;
}

function generateNumericDeviceChatId(): number {
  const rand = Math.floor(100_000_000 + Math.random() * 899_999_999);
  return -(800_000_000_000_000 + rand);
}

export async function getOrRegisterAppDevice(
  deviceId: string,
  platform = "android",
): Promise<{ chat_id: number; is_telegram_linked: boolean }> {
  const cleanId = deviceId.trim().slice(0, 128);
  const existing = await pgFetch<AppDeviceRow[]>(
    `app_devices?device_id=eq.${encodeURIComponent(cleanId)}&select=*`,
    { method: "GET" },
  );
  if (existing.length > 0) {
    const chatId = existing[0].linked_chat_id;
    await getOrCreateUser(chatId, chatId < 0 ? "__app_guest__" : null, chatId < 0 ? "کاربر اپلیکیشن" : null);
    return { chat_id: chatId, is_telegram_linked: chatId > 0 };
  }

  const guestChatId = generateNumericDeviceChatId();
  await pgFetch("bot_users", {
    method: "POST",
    body: JSON.stringify({
      chat_id: guestChatId,
      username: "__app_guest__",
      first_name: "کاربر اپلیکیشن",
      is_active: true,
    }),
  });
  await pgFetch("app_devices", {
    method: "POST",
    body: JSON.stringify({
      device_id: cleanId,
      linked_chat_id: guestChatId,
      platform,
    }),
  });
  return { chat_id: guestChatId, is_telegram_linked: false };
}

export async function unlinkAppDevice(deviceId: string): Promise<{ chat_id: number }> {
  const cleanId = deviceId.trim().slice(0, 128);
  const guestChatId = generateNumericDeviceChatId();
  await pgFetch("bot_users", {
    method: "POST",
    body: JSON.stringify({
      chat_id: guestChatId,
      username: "__app_guest__",
      first_name: "کاربر اپلیکیشن",
      is_active: true,
    }),
  });
  const rows = await pgFetch<AppDeviceRow[]>(
    `app_devices?device_id=eq.${encodeURIComponent(cleanId)}`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ linked_chat_id: guestChatId }),
    },
  );
  if (rows.length === 0) {
    await pgFetch("app_devices", {
      method: "POST",
      body: JSON.stringify({
        device_id: cleanId,
        linked_chat_id: guestChatId,
        platform: "android",
      }),
    });
  }
  return { chat_id: guestChatId };
}

export async function createAppLinkCode(
  chatId: number,
  ttlMinutes = 15,
): Promise<{ code: string; expires_at: string }> {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let code = "TP";
  for (let i = 0; i < 6; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();
  await pgFetch("app_link_codes", {
    method: "POST",
    body: JSON.stringify({
      code,
      chat_id: chatId,
      expires_at: expiresAt,
    }),
  });
  return { code, expires_at: expiresAt };
}

export async function redeemAppLinkCode(
  rawCode: string,
  deviceId?: string,
): Promise<{ ok: true; chat_id: number } | { ok: false; error: string }> {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length < 4) {
    return { ok: false, error: "کد اتصال نامعتبر است" };
  }
  const rows = await pgFetch<AppLinkCodeRow[]>(
    `app_link_codes?code=eq.${encodeURIComponent(code)}&select=*`,
    { method: "GET" },
  );
  if (rows.length === 0) {
    return { ok: false, error: "کد اتصال یافت نشد یا اشتباه است" };
  }
  const row = rows[0];
  if (row.used_at) {
    return { ok: false, error: "این کد قبلاً استفاده شده است" };
  }
  if (Date.parse(row.expires_at) < Date.now()) {
    return { ok: false, error: "اعتبار این کد به پایان رسیده است؛ دوباره از ربات کد بگیرید" };
  }

  await pgFetch(`app_link_codes?code=eq.${encodeURIComponent(code)}`, {
    method: "PATCH",
    body: JSON.stringify({ used_at: new Date().toISOString() }),
  });

  if (deviceId && deviceId.trim().length >= 8) {
    const cleanDev = deviceId.trim().slice(0, 128);
    const devRows = await pgFetch<AppDeviceRow[]>(
      `app_devices?device_id=eq.${encodeURIComponent(cleanDev)}&select=*`,
      { method: "GET" },
    );
    if (devRows.length > 0 && devRows[0].linked_chat_id < 0) {
      const oldGuestChatId = devRows[0].linked_chat_id;
      // Migrate active price target alerts created as guest to the linked Telegram account
      await pgFetch(
        `price_target_alerts?chat_id=eq.${oldGuestChatId}&is_active=eq.true`,
        {
          method: "PATCH",
          body: JSON.stringify({ chat_id: row.chat_id }),
        },
      ).catch(() => {});
    }
    if (devRows.length > 0) {
      await pgFetch(`app_devices?device_id=eq.${encodeURIComponent(cleanDev)}`, {
        method: "PATCH",
        body: JSON.stringify({ linked_chat_id: row.chat_id }),
      });
    } else {
      await pgFetch("app_devices", {
        method: "POST",
        body: JSON.stringify({
          device_id: cleanDev,
          linked_chat_id: row.chat_id,
          platform: "android",
        }),
      });
    }
  }

  return { ok: true, chat_id: row.chat_id };
}

export async function getLatestAppRelease(): Promise<AppRelease | null> {
  const rows = await pgFetch<AppRelease[]>(
    "app_releases?id=eq.1&select=*",
    { method: "GET" },
  );
  return rows[0] ?? null;
}

export async function upsertAppRelease(
  patch: Partial<AppRelease>,
): Promise<AppRelease | null> {
  const updated = await pgFetch<AppRelease[]>("app_releases?id=eq.1", {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      ...patch,
      updated_at: new Date().toISOString(),
    }),
  });
  return updated[0] ?? null;
}

export async function createAppNotification(
  chatId: number,
  kind: string,
  title: string,
  body: string,
): Promise<void> {
  await pgFetch("app_notifications", {
    method: "POST",
    body: JSON.stringify({
      chat_id: chatId,
      kind,
      title: title.slice(0, 120),
      body: body.slice(0, 1800),
      is_read: false,
    }),
  });
}

export async function listAppNotifications(
  chatId: number,
  sinceId = 0,
  limit = 25,
): Promise<import("./types.ts").AppNotification[]> {
  const filter = sinceId > 0 ? `&id=gt.${sinceId}` : "";
  return await pgFetch<import("./types.ts").AppNotification[]>(
    `app_notifications?chat_id=eq.${chatId}${filter}&order=id.desc&limit=${limit}&select=*`,
    { method: "GET" },
  );
}

export async function markAppNotificationsRead(chatId: number): Promise<void> {
  await pgFetch(`app_notifications?chat_id=eq.${chatId}&is_read=eq.false`, {
    method: "PATCH",
    body: JSON.stringify({ is_read: true }),
  });
}
