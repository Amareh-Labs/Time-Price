export interface LocalDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:MM
}

export function normalizeDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .trim();
}

export function parseFixedOffsetMinutes(tz: string): number | null {
  const m = normalizeDigits(tz).match(/^(?:UTC|GMT)?\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/i);
  if (!m) return null;
  const sign = m[1] === "-" ? -1 : 1;
  const hours = Number(m[2]);
  const mins = Number(m[3] ?? "0");
  if (hours > 14 || mins >= 60) return null;
  return sign * (hours * 60 + mins);
}

export function isValidTimezone(tz: string): boolean {
  if (parseFixedOffsetMinutes(tz) !== null) return true;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimezoneInput(raw: string): string | null {
  const cleaned = normalizeDigits(raw).trim();
  const fixed = parseFixedOffsetMinutes(cleaned);
  if (fixed !== null) {
    const sign = fixed < 0 ? "-" : "+";
    const abs = Math.abs(fixed);
    const hh = String(Math.floor(abs / 60)).padStart(2, "0");
    const mm = String(abs % 60).padStart(2, "0");
    return fixed === 0 ? "UTC" : `UTC${sign}${hh}:${mm}`;
  }
  // Try case-insensitive match on common IANA regions or direct Intl validation
  try {
    const resolved = new Intl.DateTimeFormat("en-US", { timeZone: cleaned })
      .resolvedOptions().timeZone;
    return resolved || cleaned;
  } catch {
    return null;
  }
}

export function getLocalParts(date: Date, tz: string): LocalDateTimeParts {
  const fixedMins = parseFixedOffsetMinutes(tz);
  if (fixedMins !== null) {
    const shifted = new Date(date.getTime() + fixedMins * 60_000);
    const year = shifted.getUTCFullYear();
    const month = shifted.getUTCMonth() + 1;
    const day = shifted.getUTCDate();
    const hour = shifted.getUTCHours();
    const minute = shifted.getUTCMinutes();
    const second = shifted.getUTCSeconds();
    const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const timeStr = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    return { year, month, day, hour, minute, second, dateStr, timeStr };
  }

  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const partsMap: Record<string, string> = {};
  for (const p of fmt.formatToParts(date)) {
    if (p.type !== "literal") partsMap[p.type] = p.value;
  }
  const year = Number(partsMap.year);
  const month = Number(partsMap.month);
  const day = Number(partsMap.day);
  // Intl can occasionally return "24" at midnight in some locales
  const hour = Number(partsMap.hour) % 24;
  const minute = Number(partsMap.minute);
  const second = Number(partsMap.second);
  const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const timeStr = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  return { year, month, day, hour, minute, second, dateStr, timeStr };
}

export function addCalendarDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export function localMidnightUtc(dateStr: string, tz: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const fixedMins = parseFixedOffsetMinutes(tz);
  if (fixedMins !== null) {
    return new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - fixedMins * 60_000);
  }
  // Iterative convergence handles DST changes accurately
  let guessMs = Date.UTC(y, m - 1, d, 0, 0, 0);
  for (let i = 0; i < 3; i++) {
    const p = getLocalParts(new Date(guessMs), tz);
    const localAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const targetAsUtc = Date.UTC(y, m - 1, d, 0, 0, 0);
    const diff = targetAsUtc - localAsUtc;
    if (diff === 0) break;
    guessMs += diff;
  }
  return new Date(guessMs);
}

export function getLocalDayRangeUtc(
  dateStr: string,
  tz: string,
): { startIso: string; endIso: string } {
  const start = localMidnightUtc(dateStr, tz);
  const nextDateStr = addCalendarDays(dateStr, 1);
  const end = localMidnightUtc(nextDateStr, tz);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

export function formatJalaliAndGregorian(date: Date, tz: string): string {
  const fixedMins = parseFixedOffsetMinutes(tz);
  const targetTz = fixedMins !== null ? "UTC" : tz;
  const targetDate = fixedMins !== null
    ? new Date(date.getTime() + fixedMins * 60_000)
    : date;

  const weekdayFa = new Intl.DateTimeFormat("fa-IR", {
    timeZone: targetTz,
    weekday: "long",
  }).format(targetDate);

  const jalali = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    timeZone: targetTz,
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(targetDate);

  const greg = new Intl.DateTimeFormat("en-US", {
    timeZone: targetTz,
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(targetDate);

  return `${weekdayFa}، ${jalali} (${greg})`;
}

export function formatTimeAgoFa(iso: string | null): string {
  if (!iso) return "هرگز";
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 60) return `${diffSec} ثانیه پیش`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} دقیقه پیش`;
  const hours = Math.floor(mins / 60);
  return `${hours} ساعت پیش`;
}

export function formatCountdownFa(targetIso: string, nowMs = Date.now()): string {
  const diffMs = Date.parse(targetIso) - nowMs;
  if (diffMs <= 0) return "اکنون";
  const totalMin = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours > 0) return `${hours} ساعت و ${mins} دقیقه دیگر`;
  return `${mins} دقیقه دیگر`;
}

export function parseTimeInputHHMM(raw: string): string | null {
  const cleaned = normalizeDigits(raw).replace(/\s+/g, "");
  const m = cleaned.match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m) {
    // Also allow plain hour like "10" -> "10:00"
    const hOnly = cleaned.match(/^(\d{1,2})$/);
    if (hOnly) {
      const h = Number(hOnly[1]);
      if (h >= 0 && h <= 23) return `${String(h).padStart(2, "0")}:00`;
    }
    return null;
  }
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

export function parseReminderMinutes(raw: string): number | null {
  const cleaned = normalizeDigits(raw);
  const m = cleaned.match(/^\d{1,3}$/);
  if (!m) return null;
  const val = Number(cleaned);
  if (!Number.isInteger(val) || val < 1 || val > 240) return null;
  return val;
}

/**
 * Converts a Jalali (Persian) calendar date to Gregorian YYYY-MM-DD.
 */
export function jalaliToGregorian(jy: number, jm: number, jd: number): string | null {
  if (jy < 1300 || jy > 1500 || jm < 1 || jm > 12 || jd < 1 || jd > 31) {
    return null;
  }
  const jY = jy - 979;
  const jM = jm - 1;
  const jD = jd - 1;

  let jDayNo = 365 * jY + Math.floor(jY / 33) * 8 + Math.floor(((jY % 33) + 3) / 4);
  for (let i = 0; i < jM; ++i) {
    jDayNo += i < 6 ? 31 : 30;
  }
  jDayNo += jD;

  let gDayNo = jDayNo + 79;
  let gy = 1600 + 400 * Math.floor(gDayNo / 146097);
  gDayNo %= 146097;

  let leap = true;
  if (gDayNo >= 36525) {
    gDayNo--;
    gy += 100 * Math.floor(gDayNo / 36524);
    gDayNo %= 36524;
    if (gDayNo >= 365) gDayNo++;
    else leap = false;
  }

  gy += 4 * Math.floor(gDayNo / 1461);
  gDayNo %= 1461;

  if (gDayNo >= 366) {
    leap = false;
    gDayNo--;
    gy += Math.floor(gDayNo / 365);
    gDayNo %= 365;
  }

  const gMonths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  while (gm < 12 && gDayNo >= gMonths[gm]) {
    gDayNo -= gMonths[gm];
    gm++;
  }
  const gd = gDayNo + 1;
  return `${gy}-${String(gm + 1).padStart(2, "0")}-${String(gd).padStart(2, "0")}`;
}

function parseSingleDateToken(token: string): string | null {
  const m = normalizeDigits(token).match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  // Jalali year (e.g. 1404, 1405)
  if (y >= 1350 && y <= 1499) {
    return jalaliToGregorian(y, mo, d);
  }
  // Gregorian year
  if (y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
    const dt = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0));
    if (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() + 1 === mo &&
      dt.getUTCDate() === d
    ) {
      return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }
  return null;
}

export function parseDateRangeInput(
  raw: string,
): { start: string; end: string } | { error: string } {
  const cleaned = normalizeDigits(raw);
  const tokens = cleaned.match(/\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}/g);
  if (!tokens || tokens.length === 0) {
    return {
      error:
        "⚠️ فرمت تاریخ درست نیست.\nنمونه صحیح:\n• تک‌روز: <code>2026-11-20</code> یا <code>1405/08/29</code>\n• بازه زمانی: <code>2026-11-15 تا 2026-11-25</code> یا <code>1405/08/24 تا 1405/09/04</code>",
    };
  }
  const d1 = parseSingleDateToken(tokens[0]);
  const d2 = tokens.length >= 2 ? parseSingleDateToken(tokens[1]) : d1;
  if (!d1 || !d2) {
    return { error: "⚠️ یکی از تاریخ‌های واردشده معتبر نیست." };
  }
  const start = d1 <= d2 ? d1 : d2;
  const end = d1 <= d2 ? d2 : d1;
  const spanDays = Math.round(
    (Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86_400_000,
  ) + 1;
  if (spanDays > 45) {
    return { error: "⚠️ حداکثر بازه قابل انتخاب ۴۵ روز است. لطفاً بازه کوتاه‌تری وارد کنید." };
  }
  return { start, end };
}

export function formatShortDateFa(dateStr: string, tz: string): string {
  const noonUtc = new Date(localMidnightUtc(dateStr, tz).getTime() + 12 * 3600_000);
  return formatJalaliAndGregorian(noonUtc, tz);
}

export function localDateTimeToUtc(
  dateStr: string,
  hhmm: string,
  tz: string,
): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  const fixedMins = parseFixedOffsetMinutes(tz);
  if (fixedMins !== null) {
    return new Date(Date.UTC(y, m - 1, d, hh, mm, 0) - fixedMins * 60_000);
  }
  let guessMs = Date.UTC(y, m - 1, d, hh, mm, 0);
  for (let i = 0; i < 3; i++) {
    const p = getLocalParts(new Date(guessMs), tz);
    const localAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const targetAsUtc = Date.UTC(y, m - 1, d, hh, mm, 0);
    const diff = targetAsUtc - localAsUtc;
    if (diff === 0) break;
    guessMs += diff;
  }
  return new Date(guessMs);
}

export function parseSessionNotifyMinutes(raw: string): number | null {
  const cleaned = normalizeDigits(raw);
  const m = cleaned.match(/^\d{1,3}$/);
  if (!m) return null;
  const val = Number(cleaned);
  if (!Number.isInteger(val) || val < 0 || val > 240) return null;
  return val;
}

export function convertWindowToUserTz(
  startHHMM: string,
  endHHMM: string,
  sourceTz: string,
  userTz: string,
): { start: string; end: string } {
  const now = new Date();
  const srcToday = getLocalParts(now, sourceTz).dateStr;
  const startUtc = localDateTimeToUtc(srcToday, startHHMM, sourceTz);
  const endUtc = localDateTimeToUtc(srcToday, endHHMM, sourceTz);
  return {
    start: getLocalParts(startUtc, userTz).timeStr,
    end: getLocalParts(endUtc, userTz).timeStr,
  };
}
