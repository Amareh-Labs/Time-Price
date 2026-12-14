export type ImpactLevel = "High" | "Medium" | "Low" | "Holiday";

export const ALL_CURRENCIES = [
  "USD",
  "EUR",
  "GBP",
  "JPY",
  "AUD",
  "CAD",
  "CHF",
  "NZD",
  "CNY",
] as const;

export const MAJOR_CURRENCIES = [
  "USD",
  "EUR",
  "GBP",
  "JPY",
  "CHF",
] as const;

export const ALL_IMPACTS: ImpactLevel[] = ["High", "Medium", "Low", "Holiday"];

export const CURRENCY_FLAGS: Record<string, string> = {
  USD: "🇺🇸",
  EUR: "🇪🇺",
  GBP: "🇬🇧",
  JPY: "🇯🇵",
  AUD: "🇦🇺",
  CAD: "🇨🇦",
  CHF: "🇨🇭",
  NZD: "🇳🇿",
  CNY: "🇨🇳",
  ALL: "🌐",
};

export const CURRENCY_NAMES_FA: Record<string, string> = {
  USD: "دلار آمریکا",
  EUR: "یورو اروپا",
  GBP: "پوند انگلیس",
  JPY: "ین ژاپن",
  AUD: "دلار استرالیا",
  CAD: "دلار کانادا",
  CHF: "فرانک سوئیس",
  NZD: "دلار نیوزیلند",
  CNY: "یوان چین",
  ALL: "همه ارزها",
};

export const IMPACT_META: Record<
  ImpactLevel,
  { emoji: string; badge: string; fa: string; shortFa: string }
> = {
  High: {
    emoji: "🔴",
    badge: "🔴🔥",
    fa: "خیلی مهم (قرمز)",
    shortFa: "قرمز / خیلی مهم",
  },
  Medium: {
    emoji: "🟠",
    badge: "🟠⚡",
    fa: "اهمیت متوسط (نارنجی)",
    shortFa: "نارنجی / متوسط",
  },
  Low: {
    emoji: "🟡",
    badge: "🟡💧",
    fa: "اهمیت کم (زرد)",
    shortFa: "زرد / کم",
  },
  Holiday: {
    emoji: "⚪",
    badge: "⚪🏦",
    fa: "تعطیلی بانک (خاکستری)",
    shortFa: "تعطیلی بانک",
  },
};

export const TIMEZONE_PRESETS: Array<{ label: string; tz: string }> = [
  { label: "🇮🇷 تهران (UTC+3:30)", tz: "Asia/Tehran" },
  { label: "🇦🇪 دبی (UTC+4:00)", tz: "Asia/Dubai" },
  { label: "🇬🇧 لندن (London)", tz: "Europe/London" },
  { label: "🇩🇪 برلین (Berlin)", tz: "Europe/Berlin" },
  { label: "🇺🇸 نیویورک (New York)", tz: "America/New_York" },
  { label: "🇯🇵 توکیو (Tokyo)", tz: "Asia/Tokyo" },
  { label: "🌍 UTC (00:00)", tz: "UTC" },
];

export interface UiState {
  awaiting?:
    | "daily_time"
    | "reminder_minutes"
    | "timezone"
    | "date_range"
    | "session_start"
    | "session_end"
    | "session_pre_start"
    | "session_pre_end"
    | "session_name"
    | "price_interval"
    | "price_target_input"
    | "admin_broadcast_text"
    | "admin_channel_post_text"
    | "admin_quiet_range";
  range_start?: string; // YYYY-MM-DD (in user's local calendar)
  range_end?: string;   // YYYY-MM-DD (in user's local calendar)
  pending_alert_symbol?: string;
  pending_alert_condition?: "above" | "below";
  pending_broadcast_text?: string;
}

export type PriceNotifyMode = "replace" | "edit";
export type PriceTargetCondition = "above" | "below";
export type NotifyChannel = "bot" | "app" | "both";

export interface AppNotification {
  id: number;
  chat_id: number;
  kind: string;
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
}

export interface AppRelease {
  id: number;
  version_name: string;
  version_code: number;
  apk_file_id: string | null;
  apk_url: string | null;
  release_notes: string;
  updated_at?: string;
}

export interface PriceTargetAlert {
  id: number;
  chat_id: number;
  symbol_id: string;
  condition: PriceTargetCondition;
  target_price: number;
  is_active: boolean;
  triggered_at: string | null;
  triggered_price: number | null;
  created_at?: string;
}

export interface BotUser {
  chat_id: number;
  username: string | null;
  first_name: string | null;
  timezone: string;
  daily_enabled: boolean;
  daily_time: string;
  last_daily_sent_date: string | null;
  reminder_enabled: boolean;
  reminder_minutes: number;
  currencies: string[];
  impacts: ImpactLevel[];
  ui_state: UiState;
  dashboard_message_id: number | null;
  is_active: boolean;
  session_enabled: boolean;
  session_name: string;
  session_start: string;
  session_end: string;
  session_pre_start_min: number;
  session_pre_end_min: number;
  session_days: number[];
  price_enabled: boolean;
  price_interval_hours: number;
  price_symbols: string[];
  price_last_sent_at: string | null;
  price_last_message_id: number | null;
  price_notify_mode: PriceNotifyMode;
  actual_alerts_enabled: boolean;
  notify_channel?: NotifyChannel;
  welcome_shown?: boolean;
  created_at?: string;
  updated_at?: string;
}

export const WEEKDAY_NAMES_FA: Array<{ dow: number; label: string; short: string }> = [
  { dow: 6, label: "شنبه", short: "ش" },
  { dow: 0, label: "یکشنبه", short: "۱ش" },
  { dow: 1, label: "دوشنبه", short: "۲ش" },
  { dow: 2, label: "سه‌شنبه", short: "۳ش" },
  { dow: 3, label: "چهارشنبه", short: "۴ش" },
  { dow: 4, label: "پنج‌شنبه", short: "۵ش" },
  { dow: 5, label: "جمعه", short: "ج" },
];

export const SESSION_PRESETS = [
  {
    id: "london",
    name: "🇬🇧 سشن لندن",
    tz: "Europe/London",
    start: "08:00",
    end: "17:00",
  },
  {
    id: "ny",
    name: "🇺🇸 سشن نیویورک",
    tz: "America/New_York",
    start: "08:00",
    end: "17:00",
  },
  {
    id: "overlap",
    name: "⚡ هم‌پوشانی لندن-نیویورک",
    tz: "America/New_York",
    start: "08:00",
    end: "12:00",
  },
  {
    id: "tokyo",
    name: "🇯🇵 سشن توکیو",
    tz: "Asia/Tokyo",
    start: "09:00",
    end: "18:00",
  },
] as const;

export interface EconomicEvent {
  event_key: string;
  ff_event_id: number | null;
  title: string;
  currency: string;
  impact: ImpactLevel;
  event_time_utc: string;
  time_label: string;
  is_time_masked: boolean;
  actual: string;
  forecast: string;
  previous: string;
  revision: string;
  actual_better_worse: number;
  source: string;
  week_key: string;
  ff_url: string;
  updated_at?: string;
}

export interface SyncState {
  id: number;
  last_sync_at: string | null;
  last_success_at: string | null;
  last_source: string | null;
  last_error: string | null;
  events_count: number;
  rate_limited_until: string | null;
}

export type ButtonStyle = "primary" | "success" | "danger";

export interface InlineButton {
  text: string;
  callback_data?: string;
  url?: string;
  web_app?: { url: string };
  style?: ButtonStyle;
}

export type CalendarMode =
  | "today"
  | "tomorrow"
  | "yesterday"
  | "week"
  | "nextweek"
  | "upcoming"
  | "range";
