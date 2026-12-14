import {
  claimActualAlertOnce,
  claimReminderOnce,
  claimSessionAlertOnce,
  createAppNotification,
  getActiveUsers,
  getAllActivePriceTargetAlerts,
  getChannelSchedule,
  getEnabledChannelSchedules,
  markPriceTargetAlertTriggered,
  queryEventsInRange,
  syncCalendarIfNeeded,
  updateChannelSchedule,
  updateUser,
} from "../_shared/db.ts";
import { deleteMessage, sendLongMessage, sendMessage } from "../_shared/telegram.ts";
import { buildTimePriceChannelPost } from "../_shared/channel_post.ts";
import { ASSET_BY_ID, fetchMarketQuotes, MarketQuote } from "../_shared/prices.ts";
import { dispatchUserPriceMessage } from "../_shared/price_dispatch.ts";
import {
  addCalendarDays,
  getLocalDayRangeUtc,
  getLocalParts,
  localDateTimeToUtc,
} from "../_shared/timezone.ts";
import { BotUser, EconomicEvent } from "../_shared/types.ts";
import {
  formatActualNewsAlertMessage,
  formatDailySummaryBlocks,
  formatPreNewsReminderMessage,
  formatPriceTargetTriggeredMessage,
  formatSessionAlertMessage,
} from "../_shared/ui.ts";

function isAuthorized(req: Request): boolean {
  const cronSecret = Deno.env.get("CRON_SECRET");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const auth = req.headers.get("authorization") ?? "";
  const xCron = req.headers.get("x-cron-secret") ?? "";

  if (cronSecret && xCron === cronSecret) return true;
  if (serviceKey && auth === `Bearer ${serviceKey}`) return true;
  return false;
}

function isBlockedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes("(403)") || msg.toLowerCase().includes("bot was blocked");
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

function eventMatchesUser(ev: EconomicEvent, user: BotUser): boolean {
  if (!user.impacts.includes(ev.impact)) return false;
  if (user.currencies.length === 0) return false;
  if (ev.currency === "ALL") return true;
  return user.currencies.includes(ev.currency);
}

function dateWeekday(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

function inNotifyWindow(targetMs: number, nowMs: number, preMin: number): boolean {
  const diffMin = (targetMs - nowMs) / 60_000;
  const upper = preMin === 0 ? 0.5 : preMin;
  const lower = preMin - 3;
  return diffMin <= upper && diffMin > lower;
}

function wantsBot(user: BotUser | undefined): boolean {
  if (!user || user.chat_id <= 0) return false;
  const ch = user.notify_channel ?? "bot";
  return ch === "bot" || ch === "both";
}

function wantsApp(user: BotUser | undefined): boolean {
  if (!user) return false;
  const ch = user.notify_channel ?? "bot";
  return ch === "app" || ch === "both";
}

function stripHtmlForApp(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function isInQuietWindow(now: Date, tz: string, startHHMM?: string, endHHMM?: string): boolean {
  if (!startHHMM || !endHHMM) return false;
  const startMin = timeToMinutes(startHHMM);
  const endMin = timeToMinutes(endHHMM);
  if (startMin === endMin) return false;
  const localNow = getLocalParts(now, tz || "Asia/Tehran");
  const nowMin = localNow.hour * 60 + localNow.minute;
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  return nowMin >= startMin || nowMin < endMin;
}

Deno.serve(async (req: Request) => {
  if (!isAuthorized(req)) {
    return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const now = new Date();
  const nowMs = now.getTime();
  let syncResult = await syncCalendarIfNeeded(false);

  const users = await getActiveUsers();
  let dailySentCount = 0;
  let remindersSentCount = 0;
  let actualAlertsSentCount = 0;
  let sessionAlertsSentCount = 0;
  let priceAlertsSentCount = 0;
  let priceTargetsTriggeredCount = 0;
  let channelPostsSentCount = 0;

  // Check recently passed events for Actual releases; force-refresh (max 1/min) if any pending Actual is missing
  const actualWindowStartIso = new Date(nowMs - 40 * 60_000).toISOString();
  const actualWindowEndIso = new Date(nowMs + 2 * 60_000).toISOString();
  let actualPool = await queryEventsInRange(actualWindowStartIso, actualWindowEndIso);
  const actualSubscribers = users.filter((u) => u.actual_alerts_enabled);
  if (actualSubscribers.length > 0 && !syncResult.synced) {
    const needsFreshActual = actualPool.some((ev) => {
      if (ev.is_time_masked || ev.actual.trim() !== "") return false;
      const evMs = Date.parse(ev.event_time_utc);
      if (evMs > nowMs - 60_000 || evMs < nowMs - 30 * 60_000) return false;
      return actualSubscribers.some((u) => eventMatchesUser(ev, u));
    });
    if (needsFreshActual) {
      const forcedSync = await syncCalendarIfNeeded(true);
      if (forcedSync.synced) {
        syncResult = forcedSync;
        actualPool = await queryEventsInRange(actualWindowStartIso, actualWindowEndIso);
      }
    }
  }

  // Preload live market quotes once for all due hourly users + active price target alerts
  const duePriceUsers = users.filter((u) => {
    if (!u.price_enabled || !u.price_symbols || u.price_symbols.length === 0) return false;
    const localNow = getLocalParts(now, u.timezone);
    if (localNow.minute > 5) return false;
    if (localNow.hour % u.price_interval_hours !== 0) return false;
    if (u.price_last_sent_at) {
      const lastLocal = getLocalParts(new Date(u.price_last_sent_at), u.timezone);
      if (lastLocal.dateStr === localNow.dateStr && lastLocal.hour === localNow.hour) {
        return false;
      }
    }
    return true;
  });
  const activeTargets = await getAllActivePriceTargetAlerts().catch(() => []);
  const unionSymbols = Array.from(
    new Set([
      ...duePriceUsers.flatMap((u) => u.price_symbols),
      ...activeTargets.map((t) => t.symbol_id),
    ]),
  );
  let preloadedQuotesMap: Map<string, MarketQuote> | undefined;
  if (unionSymbols.length > 0) {
    const fetched = await fetchMarketQuotes(unionSymbols).catch((e) => {
      console.warn("Price fetch error in cron:", e);
      return [] as MarketQuote[];
    });
    preloadedQuotesMap = new Map(fetched.map((q) => [q.id, q]));
  }
  const duePriceChatIds = new Set(duePriceUsers.map((u) => u.chat_id));

  // Preload upcoming events for the next 245 minutes once for all users
  const maxWindowEndIso = new Date(nowMs + 245 * 60_000).toISOString();
  const upcomingPool = await queryEventsInRange(now.toISOString(), maxWindowEndIso);

  const mainChannel = await getChannelSchedule("@TimePrice7").catch(() => null);
  const quietAllActive = Boolean(
    mainChannel?.quiet_enabled &&
    mainChannel?.quiet_scope === "all" &&
    isInQuietWindow(now, mainChannel.timezone, mainChannel.quiet_start, mainChannel.quiet_end),
  );

  const usersByChatId = new Map(users.map((u) => [u.chat_id, u]));

  for (const user of users) {
    if (quietAllActive) break;
    if (!wantsBot(user) && !wantsApp(user)) continue;
    try {
      // 1. Check Daily Summary
      if (user.daily_enabled) {
        const localNow = getLocalParts(now, user.timezone);
        if (user.last_daily_sent_date !== localNow.dateStr) {
          const nowMins = localNow.hour * 60 + localNow.minute;
          const targetMins = timeToMinutes(user.daily_time);
          // 10-minute grace window handles any minor cron jitter without double-sending
          if (nowMins >= targetMins && nowMins <= targetMins + 10) {
            // Mark sent before dispatching to prevent race duplicates
            await updateUser(user.chat_id, {
              last_daily_sent_date: localNow.dateStr,
            });
            const { startIso, endIso } = getLocalDayRangeUtc(
              localNow.dateStr,
              user.timezone,
            );
            const todayEvents = await queryEventsInRange(
              startIso,
              endIso,
              user.currencies,
              user.impacts,
            );
            const blocks = formatDailySummaryBlocks(user, todayEvents, now);
            if (wantsBot(user)) {
              await sendLongMessage(user.chat_id, blocks, [
                [
                  { text: "🗓 تقویم این هفته", callback_data: "cal:week:0", style: "success" },
                  { text: "🏠 داشبورد اصلی", callback_data: "menu:dashboard", style: "primary" },
                ],
              ]);
            }
            if (wantsApp(user)) {
              await createAppNotification(
                user.chat_id,
                "daily",
                "📅 گزارش روزانه اخبار اقتصادی",
                stripHtmlForApp(blocks.join("\n")),
              ).catch(() => {});
            }
            dailySentCount++;
          }
        }
      }

      // 2. Check Pre-News Reminders
      if (user.reminder_enabled && user.reminder_minutes > 0) {
        for (const ev of upcomingPool) {
          if (ev.is_time_masked) continue;
          if (!eventMatchesUser(ev, user)) continue;

          const diffMins = (Date.parse(ev.event_time_utc) - nowMs) / 60_000;
          const lowerBound = Math.max(0, user.reminder_minutes - 3);
          if (diffMins <= user.reminder_minutes && diffMins > lowerBound) {
            const claimed = await claimReminderOnce(
              user.chat_id,
              ev.event_key,
              user.reminder_minutes,
              ev.event_time_utc,
            );
            if (claimed) {
              const msg = formatPreNewsReminderMessage(ev, user);
              if (wantsBot(user)) {
                await sendMessage(user.chat_id, msg.text, msg.keyboard);
              }
              if (wantsApp(user)) {
                await createAppNotification(
                  user.chat_id,
                  "reminder",
                  `⏰ یادآور خبر: ${ev.currency} — ${ev.title}`,
                  stripHtmlForApp(msg.text),
                ).catch(() => {});
              }
              remindersSentCount++;
            }
          }
        }
      }

      // 2b. Check Instant Actual News Release Alerts
      if (user.actual_alerts_enabled) {
        for (const ev of actualPool) {
          if (ev.is_time_masked || ev.actual.trim() === "") continue;
          if (!eventMatchesUser(ev, user)) continue;

          const evMs = Date.parse(ev.event_time_utc);
          if (evMs > nowMs + 60_000 || evMs < nowMs - 40 * 60_000) continue;

          const claimed = await claimActualAlertOnce(
            user.chat_id,
            ev.event_key,
            ev.event_time_utc,
          );
          if (claimed) {
            const msg = formatActualNewsAlertMessage(ev, user);
            if (wantsBot(user)) {
              await sendMessage(user.chat_id, msg.text, msg.keyboard);
            }
            if (wantsApp(user)) {
              await createAppNotification(
                user.chat_id,
                "actual",
                `📢 نتیجه خبر: ${ev.currency} — ${ev.actual}`,
                stripHtmlForApp(msg.text),
              ).catch(() => {});
            }
            actualAlertsSentCount++;
          }
        }
      }

      // 3. Check Trading Session Start / End Alerts
      if (user.session_enabled && user.session_days.length > 0) {
        const localNow = getLocalParts(now, user.timezone);
        const candidateStartDates = [
          addCalendarDays(localNow.dateStr, -1),
          localNow.dateStr,
          addCalendarDays(localNow.dateStr, 1),
        ];
        const isOvernight = user.session_end <= user.session_start;

        for (const startDate of candidateStartDates) {
          if (!user.session_days.includes(dateWeekday(startDate))) continue;

          const startUtcMs = localDateTimeToUtc(
            startDate,
            user.session_start,
            user.timezone,
          ).getTime();

          if (inNotifyWindow(startUtcMs, nowMs, user.session_pre_start_min)) {
            const claimed = await claimSessionAlertOnce(
              user.chat_id,
              "start",
              startDate,
              user.session_pre_start_min,
              user.session_start,
            );
            if (claimed) {
              const alert = formatSessionAlertMessage(user, "start");
              if (wantsBot(user)) {
                await sendMessage(user.chat_id, alert.text, alert.keyboard);
              }
              if (wantsApp(user)) {
                await createAppNotification(
                  user.chat_id,
                  "session",
                  `🕒 شروع سشن ${user.session_name}`,
                  stripHtmlForApp(alert.text),
                ).catch(() => {});
              }
              sessionAlertsSentCount++;
            }
          }

          const endDate = isOvernight ? addCalendarDays(startDate, 1) : startDate;
          const endUtcMs = localDateTimeToUtc(
            endDate,
            user.session_end,
            user.timezone,
          ).getTime();

          if (inNotifyWindow(endUtcMs, nowMs, user.session_pre_end_min)) {
            const claimed = await claimSessionAlertOnce(
              user.chat_id,
              "end",
              startDate,
              user.session_pre_end_min,
              user.session_end,
            );
            if (claimed) {
              const alert = formatSessionAlertMessage(user, "end");
              if (wantsBot(user)) {
                await sendMessage(user.chat_id, alert.text, alert.keyboard);
              }
              if (wantsApp(user)) {
                await createAppNotification(
                  user.chat_id,
                  "session",
                  `🔔 پایان سشن ${user.session_name}`,
                  stripHtmlForApp(alert.text),
                ).catch(() => {});
              }
              sessionAlertsSentCount++;
            }
          }
        }
      }

      // 4. Check Scheduled Market Price Updates (with anti-spam replace/edit)
      if (duePriceChatIds.has(user.chat_id) && preloadedQuotesMap) {
        const sent = await dispatchUserPriceMessage(user, preloadedQuotesMap, true);
        if (sent) priceAlertsSentCount++;
      }
    } catch (err) {
      if (isBlockedError(err)) {
        await updateUser(user.chat_id, { is_active: false }).catch(() => {});
      } else {
        console.error(`Error processing user ${user.chat_id}:`, err);
      }
    }
  }

  // 4b. Process Price Target Alerts
  if (!quietAllActive && activeTargets.length > 0 && preloadedQuotesMap) {
    for (const target of activeTargets) {
      const targetUser = usersByChatId.get(target.chat_id);
      if (!wantsBot(targetUser) && !wantsApp(targetUser)) continue;
      const quote = preloadedQuotesMap.get(target.symbol_id);
      const asset = ASSET_BY_ID.get(target.symbol_id);
      if (!quote || !asset) continue;

      const hit = target.condition === "above"
        ? quote.price >= Number(target.target_price)
        : quote.price <= Number(target.target_price);
      if (!hit) continue;

      try {
        const claimed = await markPriceTargetAlertTriggered(target.id, quote.price);
        if (!claimed) continue;
        const msg = formatPriceTargetTriggeredMessage(target, asset, quote);
        if (wantsBot(targetUser)) {
          await sendMessage(target.chat_id, msg.text, msg.keyboard);
        }
        if (wantsApp(targetUser)) {
          await createAppNotification(
            target.chat_id,
            "target",
            `🎯 تارگت قیمت ${asset.nameFa} رسید`,
            stripHtmlForApp(msg.text),
          ).catch(() => {});
        }
        priceTargetsTriggeredCount++;
      } catch (err) {
        if (isBlockedError(err)) {
          await updateUser(target.chat_id, { is_active: false }).catch(() => {});
        } else {
          console.error(`Price target alert error #${target.id}:`, err);
        }
      }
    }
  }

  // 5. Process scheduled Telegram channels (e.g. @TimePrice7 every 10 minutes)
  const forceChannel = new URL(req.url).searchParams.get("force_channel") === "1";
  const channels = await getEnabledChannelSchedules().catch(() => []);
  for (const ch of channels) {
    try {
      if (!forceChannel && ch.quiet_enabled && isInQuietWindow(now, ch.timezone, ch.quiet_start, ch.quiet_end)) {
        continue;
      }
      const localNow = getLocalParts(now, ch.timezone);
      const totalMins = localNow.hour * 60 + localNow.minute;
      const interval = Math.max(1, ch.interval_minutes);
      const slotTotalMins = Math.floor(totalMins / interval) * interval;
      const minuteInSlot = totalMins - slotTotalMins;
      if (!forceChannel && minuteInSlot > 3) continue;

      const slotIndex = Math.floor(slotTotalMins / interval);
      const slotHour = Math.floor(slotTotalMins / 60);
      const slotMin = slotTotalMins % 60;
      const slotKey = `${localNow.dateStr} ${String(slotHour).padStart(2, "0")}:${String(slotMin).padStart(2, "0")}`;
      if (!forceChannel && ch.last_sent_slot === slotKey) continue;

      const buttonStyle: "danger" | "success" = (forceChannel && ch.last_sent_slot === slotKey)
        ? ((ch.last_message_id ?? 0) % 2 === 0 ? "danger" : "success")
        : (slotIndex % 2 === 0 ? "danger" : "success");

      const post = await buildTimePriceChannelPost(ch.channel_id, ch.timezone, buttonStyle);
      const sent = await sendMessage(ch.channel_id, post.text, post.keyboard);
      if (
        ch.replace_previous &&
        ch.last_message_id &&
        sent.message_id &&
        ch.last_message_id !== sent.message_id
      ) {
        await deleteMessage(ch.channel_id, ch.last_message_id);
      }
      await updateChannelSchedule(ch.channel_id, {
        last_sent_slot: slotKey,
        last_message_id: sent.message_id ?? ch.last_message_id,
      });
      channelPostsSentCount++;
    } catch (err) {
      console.error(`Channel post error for ${ch.channel_id}:`, err);
    }
  }

  return new Response(
    JSON.stringify({
      ok: true,
      sync: syncResult,
      usersChecked: users.length,
      dailySentCount,
      remindersSentCount,
      actualAlertsSentCount,
      sessionAlertsSentCount,
      priceAlertsSentCount,
      priceTargetsTriggeredCount,
      channelPostsSentCount,
    }),
    { headers: { "Content-Type": "application/json" } },
  );
});
