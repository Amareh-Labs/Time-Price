-- Forex Factory Telegram Bot Schema
-- Hosted on Supabase Postgres

create extension if not exists pg_cron with schema extensions;
create extension if not exists pg_net with schema extensions;

create table if not exists public.bot_users (
  chat_id bigint primary key,
  username text,
  first_name text,
  timezone text not null default 'Asia/Tehran',
  daily_enabled boolean not null default true,
  daily_time text not null default '10:00',
  last_daily_sent_date text,
  reminder_enabled boolean not null default true,
  reminder_minutes integer not null default 15 check (reminder_minutes >= 1 and reminder_minutes <= 240),
  currencies text[] not null default array['USD','EUR','GBP','JPY','AUD','CAD','CHF','NZD'],
  impacts text[] not null default array['High','Medium'],
  ui_state jsonb not null default '{}'::jsonb,
  dashboard_message_id bigint,
  is_active boolean not null default true,
  session_enabled boolean not null default false,
  session_name text not null default 'سشن معاملاتی من',
  session_start text not null default '11:30',
  session_end text not null default '20:00',
  session_pre_start_min integer not null default 15 check (session_pre_start_min >= 0 and session_pre_start_min <= 240),
  session_pre_end_min integer not null default 15 check (session_pre_end_min >= 0 and session_pre_end_min <= 240),
  session_days integer[] not null default array[1,2,3,4,5],
  price_enabled boolean not null default false,
  price_interval_hours integer not null default 1 check (price_interval_hours >= 1 and price_interval_hours <= 24),
  price_symbols text[] not null default array['TG:geram18','TG:sekee','TG:nim','TG:rob','TG:price_dollar_rl','TG:price_eur','TG:oil_brent','OANDA:XAUUSD','TVC:DXY','FX:EURUSD','NYMEX:CL1!','NASDAQ:NDX','BINANCE:BTCUSDT','BINANCE:ETHUSDT','NB:usdt-rls','NB:btc-rls'],
  price_last_sent_at timestamptz,
  price_last_message_id bigint,
  price_notify_mode text not null default 'replace' check (price_notify_mode in ('replace','edit')),
  actual_alerts_enabled boolean not null default true,
  welcome_shown boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.bot_users add column if not exists session_enabled boolean not null default false;
alter table public.bot_users add column if not exists session_name text not null default 'سشن معاملاتی من';
alter table public.bot_users add column if not exists session_start text not null default '11:30';
alter table public.bot_users add column if not exists session_end text not null default '20:00';
alter table public.bot_users add column if not exists session_pre_start_min integer not null default 15;
alter table public.bot_users add column if not exists session_pre_end_min integer not null default 15;
alter table public.bot_users add column if not exists session_days integer[] not null default array[1,2,3,4,5];
alter table public.bot_users add column if not exists price_enabled boolean not null default false;
alter table public.bot_users add column if not exists price_interval_hours integer not null default 1;
alter table public.bot_users add column if not exists price_symbols text[] not null default array['TG:geram18','TG:sekee','TG:nim','TG:rob','TG:price_dollar_rl','TG:price_eur','TG:oil_brent','OANDA:XAUUSD','TVC:DXY','FX:EURUSD','NYMEX:CL1!','NASDAQ:NDX','BINANCE:BTCUSDT','BINANCE:ETHUSDT','NB:usdt-rls','NB:btc-rls'];
alter table public.bot_users alter column price_symbols set default array['TG:geram18','TG:sekee','TG:nim','TG:rob','TG:price_dollar_rl','TG:price_eur','TG:oil_brent','OANDA:XAUUSD','TVC:DXY','FX:EURUSD','NYMEX:CL1!','NASDAQ:NDX','BINANCE:BTCUSDT','BINANCE:ETHUSDT','NB:usdt-rls','NB:btc-rls'];
update public.bot_users
set price_symbols = array['TG:geram18','TG:sekee','TG:nim','TG:rob','TG:price_dollar_rl','TG:price_eur','TG:oil_brent','OANDA:XAUUSD','TVC:DXY','FX:EURUSD','NYMEX:CL1!','NASDAQ:NDX','BINANCE:BTCUSDT','BINANCE:ETHUSDT','NB:usdt-rls','NB:btc-rls']
where price_symbols = array['OANDA:XAUUSD','FX:EURUSD','TVC:DXY','NASDAQ:NDX','BINANCE:BTCUSDT','BINANCE:ETHUSDT','NB:usdt-rls','NB:btc-rls'];
alter table public.bot_users add column if not exists price_last_sent_at timestamptz;
alter table public.bot_users add column if not exists price_last_message_id bigint;
alter table public.bot_users add column if not exists price_notify_mode text not null default 'replace';
alter table public.bot_users add column if not exists actual_alerts_enabled boolean not null default true;
alter table public.bot_users add column if not exists welcome_shown boolean not null default false;

create table if not exists public.economic_events (
  event_key text primary key,
  ff_event_id bigint,
  title text not null,
  currency text not null,
  impact text not null check (impact in ('High','Medium','Low','Holiday')),
  event_time_utc timestamptz not null,
  time_label text not null default '',
  is_time_masked boolean not null default false,
  actual text not null default '',
  forecast text not null default '',
  previous text not null default '',
  revision text not null default '',
  actual_better_worse smallint not null default 0,
  source text not null,
  week_key text not null,
  ff_url text not null default '',
  updated_at timestamptz not null default now()
);

create index if not exists idx_economic_events_time on public.economic_events (event_time_utc);
create index if not exists idx_economic_events_week on public.economic_events (week_key);
create index if not exists idx_economic_events_currency_impact on public.economic_events (currency, impact);
alter table public.economic_events drop constraint if exists economic_events_ff_event_id_key;
create index if not exists idx_economic_events_ff_id on public.economic_events (ff_event_id);

create table if not exists public.sent_reminders (
  id bigserial primary key,
  chat_id bigint not null references public.bot_users(chat_id) on delete cascade,
  event_key text not null,
  reminder_minutes integer not null,
  event_time_utc timestamptz not null,
  sent_at timestamptz not null default now(),
  unique (chat_id, event_key, reminder_minutes, event_time_utc)
);

create index if not exists idx_sent_reminders_sent_at on public.sent_reminders (sent_at);

create table if not exists public.sent_session_alerts (
  id bigserial primary key,
  chat_id bigint not null references public.bot_users(chat_id) on delete cascade,
  alert_kind text not null check (alert_kind in ('start','end')),
  session_date text not null,
  notify_min integer not null,
  target_time text not null,
  sent_at timestamptz not null default now(),
  unique (chat_id, alert_kind, session_date, notify_min, target_time)
);

create table if not exists public.calendar_sync_state (
  id integer primary key default 1 check (id = 1),
  last_sync_at timestamptz,
  last_success_at timestamptz,
  last_source text,
  last_error text,
  events_count integer not null default 0,
  rate_limited_until timestamptz
);

insert into public.calendar_sync_state (id) values (1) on conflict (id) do nothing;

create table if not exists public.channel_schedules (
  channel_id text primary key,
  enabled boolean not null default true,
  interval_minutes integer not null default 10 check (interval_minutes >= 1 and interval_minutes <= 1440),
  timezone text not null default 'Asia/Tehran',
  replace_previous boolean not null default false,
  last_sent_slot text,
  last_message_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.channel_schedules (channel_id, enabled, interval_minutes, timezone, replace_previous)
values ('@TimePrice7', true, 10, 'Asia/Tehran', false)
on conflict (channel_id) do update
set enabled = excluded.enabled,
    interval_minutes = excluded.interval_minutes,
    timezone = excluded.timezone;

-- Auto-update updated_at trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_bot_users_updated_at on public.bot_users;
create trigger trg_bot_users_updated_at
before update on public.bot_users
for each row execute function public.set_updated_at();

drop trigger if exists trg_economic_events_updated_at on public.economic_events;
create trigger trg_economic_events_updated_at
before update on public.economic_events
for each row execute function public.set_updated_at();

-- Enable RLS and lock down public access (Edge Functions use service_role key)
alter table public.bot_users enable row level security;
alter table public.economic_events enable row level security;
alter table public.sent_reminders enable row level security;
alter table public.sent_session_alerts enable row level security;
alter table public.calendar_sync_state enable row level security;
alter table public.channel_schedules enable row level security;

create table if not exists public.sent_actual_alerts (
  id bigserial primary key,
  chat_id bigint not null references public.bot_users(chat_id) on delete cascade,
  event_key text not null,
  event_time_utc timestamptz not null,
  sent_at timestamptz not null default now(),
  unique (chat_id, event_key, event_time_utc)
);

create index if not exists idx_sent_actual_alerts_sent_at on public.sent_actual_alerts (sent_at);
alter table public.sent_actual_alerts enable row level security;

create table if not exists public.price_target_alerts (
  id bigserial primary key,
  chat_id bigint not null references public.bot_users(chat_id) on delete cascade,
  symbol_id text not null,
  condition text not null check (condition in ('above','below')),
  target_price numeric not null check (target_price > 0),
  is_active boolean not null default true,
  triggered_at timestamptz,
  triggered_price numeric,
  created_at timestamptz not null default now()
);

create index if not exists idx_price_target_alerts_active on public.price_target_alerts (is_active, chat_id);
alter table public.price_target_alerts enable row level security;

create table if not exists public.app_devices (
  device_id text primary key,
  linked_chat_id bigint not null references public.bot_users(chat_id) on delete cascade,
  platform text not null default 'android',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_app_devices_chat on public.app_devices (linked_chat_id);
alter table public.app_devices enable row level security;

drop trigger if exists trg_app_devices_updated_at on public.app_devices;
create trigger trg_app_devices_updated_at
before update on public.app_devices
for each row execute function public.set_updated_at();

create table if not exists public.app_link_codes (
  code text primary key,
  chat_id bigint not null references public.bot_users(chat_id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_app_link_codes_chat on public.app_link_codes (chat_id, created_at desc);
alter table public.app_link_codes enable row level security;

create table if not exists public.app_releases (
  id integer primary key default 1 check (id = 1),
  version_name text not null default '1.0.0',
  version_code integer not null default 1,
  apk_file_id text,
  apk_url text,
  release_notes text not null default '',
  updated_at timestamptz not null default now()
);

insert into public.app_releases (id) values (1) on conflict (id) do nothing;
alter table public.app_releases enable row level security;

alter table public.channel_schedules
  add column if not exists quiet_enabled boolean not null default false,
  add column if not exists quiet_start text not null default '00:00',
  add column if not exists quiet_end text not null default '07:00',
  add column if not exists quiet_scope text not null default 'channel';

create table if not exists public.market_quotes_cache (
  cache_key text primary key,
  payload jsonb not null,
  fetched_at timestamptz not null default now()
);

alter table public.market_quotes_cache enable row level security;

alter table public.bot_users
  add column if not exists notify_channel text not null default 'bot';

create table if not exists public.app_notifications (
  id bigserial primary key,
  chat_id bigint not null references public.bot_users(chat_id) on delete cascade,
  kind text not null default 'info',
  title text not null,
  body text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_app_notifications_chat_id on public.app_notifications (chat_id, id desc);
alter table public.app_notifications enable row level security;
