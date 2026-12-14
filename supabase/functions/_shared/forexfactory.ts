import { EconomicEvent, ImpactLevel } from "./types.ts";
import { addCalendarDays, getLocalParts } from "./timezone.ts";

export interface FetchWeekResult {
  events: EconomicEvent[];
  weekKeys: string[];
  source: "forexfactory_html" | "faireconomy_json";
  rateLimitedRetryAfterSec?: number;
}

function normalizeImpact(raw: string | undefined | null): ImpactLevel {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "high" || v === "red") return "High";
  if (v === "medium" || v === "med" || v === "orange") return "Medium";
  if (v === "low" || v === "yellow") return "Low";
  return "Holiday";
}

function normalizeCurrency(raw: string | undefined | null): string {
  const c = (raw ?? "").trim().toUpperCase();
  return c || "ALL";
}

function getNewYorkWeekday(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

export function getForexFactoryWeekKey(date: Date): string {
  const ny = getLocalParts(date, "America/New_York");
  const dow = getNewYorkWeekday(ny.dateStr); // 0 = Sun
  return addCalendarDays(ny.dateStr, -dow);
}

async function makeEventKey(
  weekKey: string,
  currency: string,
  title: string,
  eventTimeIso: string,
  occurrenceIndex: number,
): Promise<string> {
  const raw = `${weekKey}|${currency}|${title.trim().toLowerCase()}|${eventTimeIso}|${occurrenceIndex}`;
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  const hex = Array.from(new Uint8Array(buf))
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `ff_${hex}`;
}

/**
 * Extracts a balanced JSON array starting right after `key:` inside a JS object literal.
 */
function extractJsArrayProperty(jsText: string, propName: string): string | null {
  const re = new RegExp(`\\b${propName}\\s*:\\s*\\[`);
  const m = re.exec(jsText);
  if (!m) return null;
  const startIdx = m.index + m[0].length - 1; // index of '['
  let depth = 0;
  let inString = false;
  let quoteChar = "";
  let escaped = false;

  for (let i = startIdx; i < jsText.length; i++) {
    const ch = jsText[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inString) {
      if (ch === "\\") {
        escaped = true;
      } else if (ch === quoteChar) {
        inString = false;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = true;
      quoteChar = ch;
    } else if (ch === "[") {
      depth++;
    } else if (ch === "]") {
      depth--;
      if (depth === 0) {
        return jsText.slice(startIdx, i + 1);
      }
    }
  }
  return null;
}

interface FfHtmlEvent {
  id?: number;
  name?: string;
  currency?: string;
  dateline?: number;
  impactName?: string;
  timeLabel?: string;
  timeMasked?: boolean;
  actual?: string;
  forecast?: string;
  previous?: string;
  revision?: string;
  actualBetterWorse?: number;
  url?: string;
}

interface FfHtmlDay {
  date?: string;
  dateline?: number;
  events?: FfHtmlEvent[];
}

export async function parseForexFactoryHtml(html: string): Promise<EconomicEvent[]> {
  const marker = "window.calendarComponentStates[1]";
  const idx = html.indexOf(marker);
  if (idx === -1) {
    throw new Error("calendarComponentStates[1] not found in Forex Factory HTML");
  }
  const slice = html.slice(idx, idx + 450_000);
  const daysJson = extractJsArrayProperty(slice, "days");
  if (!daysJson) {
    throw new Error("Could not extract days array from calendarComponentStates[1]");
  }

  const days = JSON.parse(daysJson) as FfHtmlDay[];
  if (!Array.isArray(days)) {
    throw new Error("Parsed days is not an array");
  }

  const events: EconomicEvent[] = [];
  const seenCounts = new Map<string, number>();

  for (const day of days) {
    if (!Array.isArray(day.events)) continue;
    for (const ev of day.events) {
      const title = (ev.name ?? "").trim();
      const dateline = Number(ev.dateline);
      if (!title || !Number.isFinite(dateline) || dateline <= 0) continue;

      const dt = new Date(dateline * 1000);
      const eventTimeIso = dt.toISOString();
      const currency = normalizeCurrency(ev.currency);
      const impact = normalizeImpact(ev.impactName);
      const weekKey = getForexFactoryWeekKey(dt);
      const timeLabel = (ev.timeLabel ?? "").trim();
      const isTimeMasked = Boolean(ev.timeMasked) ||
        /^(all day|tentative|day \d+)$/i.test(timeLabel);

      const dupBase = `${weekKey}|${currency}|${title.toLowerCase()}|${eventTimeIso}`;
      const occ = seenCounts.get(dupBase) ?? 0;
      seenCounts.set(dupBase, occ + 1);

      const eventKey = await makeEventKey(weekKey, currency, title, eventTimeIso, occ);
      const rawUrl = (ev.url ?? "").trim();
      const ffUrl = rawUrl.startsWith("http")
        ? rawUrl
        : rawUrl
        ? `https://www.forexfactory.com${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}`
        : "";

      events.push({
        event_key: eventKey,
        ff_event_id: typeof ev.id === "number" ? ev.id : null,
        title,
        currency,
        impact,
        event_time_utc: eventTimeIso,
        time_label: timeLabel,
        is_time_masked: isTimeMasked,
        actual: (ev.actual ?? "").trim(),
        forecast: (ev.forecast ?? "").trim(),
        previous: (ev.previous ?? "").trim(),
        revision: (ev.revision ?? "").trim(),
        actual_better_worse: Number(ev.actualBetterWorse ?? 0) || 0,
        source: "forexfactory_html",
        week_key: weekKey,
        ff_url: ffUrl,
      });
    }
  }

  return events;
}

interface FairEconomyItem {
  title?: string;
  country?: string;
  date?: string;
  impact?: string;
  forecast?: string;
  previous?: string;
}

export async function parseFairEconomyJson(items: FairEconomyItem[]): Promise<EconomicEvent[]> {
  if (!Array.isArray(items)) {
    throw new Error("FairEconomy JSON feed is not an array");
  }

  const events: EconomicEvent[] = [];
  const seenCounts = new Map<string, number>();

  for (const item of items) {
    const title = (item.title ?? "").trim();
    const rawDate = (item.date ?? "").trim();
    if (!title || !rawDate) continue;

    const parsedMs = Date.parse(rawDate);
    if (!Number.isFinite(parsedMs)) continue;

    const dt = new Date(parsedMs);
    const eventTimeIso = dt.toISOString();
    const currency = normalizeCurrency(item.country);
    const impact = normalizeImpact(item.impact);
    const weekKey = getForexFactoryWeekKey(dt);

    // Format NY local time label cleanly
    const nyParts = getLocalParts(dt, "America/New_York");
    const isHoliday = impact === "Holiday";
    const isMidnightPlaceholder = isHoliday && nyParts.hour === 0 && nyParts.minute === 0;
    const hour12 = nyParts.hour % 12 || 12;
    const ampm = nyParts.hour >= 12 ? "pm" : "am";
    const timeLabel = isMidnightPlaceholder
      ? "All Day"
      : `${hour12}:${String(nyParts.minute).padStart(2, "0")}${ampm}`;

    const dupBase = `${weekKey}|${currency}|${title.toLowerCase()}|${eventTimeIso}`;
    const occ = seenCounts.get(dupBase) ?? 0;
    seenCounts.set(dupBase, occ + 1);

    const eventKey = await makeEventKey(weekKey, currency, title, eventTimeIso, occ);

    events.push({
      event_key: eventKey,
      ff_event_id: null,
      title,
      currency,
      impact,
      event_time_utc: eventTimeIso,
      time_label: timeLabel,
      is_time_masked: isMidnightPlaceholder,
      actual: "",
      forecast: (item.forecast ?? "").trim(),
      previous: (item.previous ?? "").trim(),
      revision: "",
      actual_better_worse: 0,
      source: "faireconomy_json",
      week_key: weekKey,
      ff_url: "https://www.forexfactory.com/calendar",
    });
  }

  return events;
}

const FF_MONTHS = [
  "jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec",
];

export function weekKeyToFfParam(weekKey: string): string {
  const [y, m, d] = weekKey.split("-").map(Number);
  const mon = FF_MONTHS[(m || 1) - 1] ?? "jan";
  return `${mon}${d}.${y}`;
}

export function getWeekKeysCoveringRange(
  startDateStr: string,
  endDateStr: string,
): string[] {
  const keys = new Set<string>();
  let cur = addCalendarDays(startDateStr, -1);
  const stop = addCalendarDays(endDateStr, 1);
  let guard = 0;
  while (cur <= stop && guard < 90) {
    const dt = new Date(`${cur}T12:00:00Z`);
    keys.add(getForexFactoryWeekKey(dt));
    cur = addCalendarDays(cur, 1);
    guard++;
  }
  return Array.from(keys).sort();
}

async function fetchFromForexFactoryHtml(weekParam: string): Promise<EconomicEvent[]> {
  const res = await fetch(`https://www.forexfactory.com/calendar?week=${encodeURIComponent(weekParam)}`, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
    },
  });
  if (!res.ok) {
    throw new Error(`ForexFactory HTML HTTP ${res.status} (${weekParam})`);
  }
  const html = await res.text();
  return await parseForexFactoryHtml(html);
}

function dedupeEvents(events: EconomicEvent[]): EconomicEvent[] {
  const byKey = new Map<string, EconomicEvent>();
  const seenFfIds = new Set<number>();
  for (const ev of events) {
    if (ev.ff_event_id !== null) {
      if (seenFfIds.has(ev.ff_event_id)) continue;
      seenFfIds.add(ev.ff_event_id);
    }
    if (!byKey.has(ev.event_key)) {
      byKey.set(ev.event_key, ev);
    }
  }
  return Array.from(byKey.values());
}

export async function fetchForexFactoryWeeks(
  weekKeys: string[],
): Promise<FetchWeekResult> {
  let allEvents: EconomicEvent[] = [];
  for (const wk of weekKeys.slice(0, 8)) {
    try {
      const evs = await fetchFromForexFactoryHtml(weekKeyToFfParam(wk));
      allEvents = allEvents.concat(evs);
    } catch (err) {
      console.warn(`Failed fetching FF week ${wk}:`, err);
    }
  }
  const deduped = dedupeEvents(allEvents);
  const actualKeys = Array.from(new Set(deduped.map((e) => e.week_key)));
  return {
    events: deduped,
    weekKeys: actualKeys,
    source: "forexfactory_html",
  };
}

async function fetchFromFairEconomyJson(
  which: "thisweek" | "nextweek",
): Promise<{ events: EconomicEvent[]; retryAfterSec?: number; notFound?: boolean }> {
  const res = await fetch(`https://nfs.faireconomy.media/ff_calendar_${which}.json`, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; TradeCalendarBot/1.0)",
      "Accept": "application/json",
    },
  });
  if (res.status === 404) {
    return { events: [], notFound: true };
  }
  if (res.status === 429) {
    const ra = Number(res.headers.get("Retry-After") ?? "600");
    return {
      events: [],
      retryAfterSec: Number.isFinite(ra) && ra > 0 ? ra : 600,
    };
  }
  if (!res.ok) {
    throw new Error(`FairEconomy JSON (${which}) HTTP ${res.status}`);
  }
  const json = await res.json();
  return { events: await parseFairEconomyJson(json) };
}

export async function fetchForexFactoryCalendar(): Promise<FetchWeekResult> {
  // 1. Try authoritative Forex Factory HTML first (includes actuals, revisions, timeMasked, next & last week)
  try {
    const thisEvents = await fetchFromForexFactoryHtml("this");
    let allEvents = [...thisEvents];
    const lastWeekKey = addCalendarDays(getForexFactoryWeekKey(new Date()), -7);
    const [nextRes, lastRes] = await Promise.allSettled([
      fetchFromForexFactoryHtml("next"),
      fetchFromForexFactoryHtml(weekKeyToFfParam(lastWeekKey)),
    ]);
    if (nextRes.status === "fulfilled") allEvents = allEvents.concat(nextRes.value);
    if (lastRes.status === "fulfilled") allEvents = allEvents.concat(lastRes.value);

    if (allEvents.length > 0) {
      const deduped = dedupeEvents(allEvents);
      const weekKeys = Array.from(new Set(deduped.map((e) => e.week_key)));
      return { events: deduped, weekKeys, source: "forexfactory_html" };
    }
  } catch (err) {
    console.warn("ForexFactory HTML primary failed, falling back to FairEconomy JSON:", err);
  }

  // 2. Fallback to FairEconomy CDN JSON (Forex Factory official feed)
  const thisRes = await fetchFromFairEconomyJson("thisweek");
  if (thisRes.retryAfterSec) {
    return {
      events: [],
      weekKeys: [],
      source: "faireconomy_json",
      rateLimitedRetryAfterSec: thisRes.retryAfterSec,
    };
  }

  let allEvents = [...thisRes.events];
  const nextRes = await fetchFromFairEconomyJson("nextweek");
  if (!nextRes.notFound && !nextRes.retryAfterSec && nextRes.events.length > 0) {
    allEvents = allEvents.concat(nextRes.events);
  }

  const weekKeys = Array.from(new Set(allEvents.map((e) => e.week_key)));
  return { events: allEvents, weekKeys, source: "faireconomy_json" };
}
