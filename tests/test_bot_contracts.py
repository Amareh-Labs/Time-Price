"""Static & contract checks for Telegram Bot UI callbacks, HTML tags, and SQL schema."""

import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent


def test_callback_data_under_64_bytes() -> None:
    ui_ts = (ROOT / "supabase" / "functions" / "_shared" / "ui.ts").read_text(encoding="utf-8")
    # Find literal callback_data strings
    literals = re.findall(r'callback_data:\s*"([^"]+)"', ui_ts)
    assert len(literals) >= 10, "Expected static callback_data literals in ui.ts"
    for cb in literals:
        byte_len = len(cb.encode("utf-8"))
        assert 1 <= byte_len <= 64, f"callback_data too long ({byte_len} bytes): {cb}"

    # Check longest dynamic callback_data templates
    sample_dynamic = [
        "calrefresh:upcoming:999",
        "tz:set:America/Argentina/Buenos_Aires",
        "curr:toggle:USD",
        "imp:toggle:Holiday",
        "daily:set:23:59",
        "rem:set:240",
    ]
    for cb in sample_dynamic:
        assert len(cb.encode("utf-8")) <= 64, f"Dynamic callback_data exceeds 64 bytes: {cb}"


def test_no_unsupported_html_attributes_in_ui() -> None:
    ui_ts = (ROOT / "supabase" / "functions" / "_shared" / "ui.ts").read_text(encoding="utf-8")
    assert 'style="color:' not in ui_ts, "Telegram HTML parse_mode rejects inline CSS style attributes"
    assert "<br" not in ui_ts.lower(), "Telegram HTML parse_mode rejects <br> tags"


def test_button_styles_valid() -> None:
    ui_ts = (ROOT / "supabase" / "functions" / "_shared" / "ui.ts").read_text(encoding="utf-8")
    styles = re.findall(r'style:\s*"([^"]+)"', ui_ts)
    assert len(styles) > 0
    for s in styles:
        assert s in {"primary", "success", "danger"}, f"Invalid Telegram button style: {s}"


def test_sql_schema_has_required_tables() -> None:
    sql = (ROOT / "supabase" / "migrations" / "001_init.sql").read_text(encoding="utf-8")
    for tbl in [
        "bot_users",
        "economic_events",
        "sent_reminders",
        "sent_actual_alerts",
        "sent_session_alerts",
        "calendar_sync_state",
        "channel_schedules",
        "price_target_alerts",
        "app_devices",
        "app_link_codes",
        "app_releases",
    ]:
        assert f"public.{tbl}" in sql, f"Missing table {tbl}"
    assert "session_enabled" in sql and "session_pre_start_min" in sql
    for col in [
        "price_enabled",
        "price_interval_hours",
        "price_symbols",
        "price_last_message_id",
        "price_notify_mode",
        "actual_alerts_enabled",
        "welcome_shown",
    ]:
        assert col in sql, f"Missing column {col}"
    assert (ROOT / "supabase" / "functions" / "_shared" / "channel_post.ts").exists()
    inline_path = ROOT / "supabase" / "functions" / "_shared" / "inline.ts"
    assert inline_path.exists()
    inline_ts = inline_path.read_text(encoding="utf-8")
    assert "𝗧𝗼𝗺𝗮𝗻 𝗖𝗿𝘆𝗽𝘁𝗼" in inline_ts and "𝗨𝗦𝗗𝗧 𝗖𝗿𝘆𝗽𝘁𝗼" in inline_ts and "𝗙𝗼𝗿𝗲𝘅" in inline_ts and "𝗨𝗦 𝗦𝘁𝗼𝗰𝗸𝘀" in inline_ts
    assert "TimePrice7" in inline_ts and "Trade_CalenderBOT" in inline_ts
    assert "thumbnail_url" in inline_ts and "isChannelMember" in inline_ts
    wh_ts = (ROOT / "supabase" / "functions" / "telegram-webhook" / "index.ts").read_text(encoding="utf-8")
    assert "action:check_join" in wh_ts and "isChannelMember" in wh_ts


def test_price_callbacks_under_64_bytes() -> None:
    prices_ts = (ROOT / "supabase" / "functions" / "_shared" / "prices.ts").read_text(encoding="utf-8")
    ids = re.findall(r'id:\s*"([^"]+)"', prices_ts)
    assert len(ids) >= 20
    for sym_id in ids:
        for prefix in ("ptog:", "ptarget:sym:"):
            cb = f"{prefix}{sym_id}"
            assert len(cb.encode("utf-8")) <= 64, f"Price callback_data exceeds 64 bytes: {cb}"


def test_mini_app_html_and_api_present() -> None:
    html = (ROOT / "mini-app" / "index.html").read_text(encoding="utf-8")
    assert "telegram-web-app.js" in html
    assert "xbxsbsvvnmmvpavwdtov.supabase.co/functions/v1/mini-app" in html
    assert "X-Mini-App-Auth" in html
    assert "tab-prices" in html and "save-prices-btn" in html
    assert "tab-tools" in html and "conv-amount" in html and "bot-link-code-input" in html
    assert "bottom-nav" in html and "cat-grid-2rows" in html and "price-quick-jump" in html
    assert "mouse-glow" in html and "liquid-card" in html
    mini_ts = (ROOT / "supabase" / "functions" / "mini-app" / "index.ts").read_text(encoding="utf-8")
    assert "device_auth" in mini_ts and "link_bot_code" in mini_ts
    assert (ROOT / "supabase" / "functions" / "_shared" / "auth.ts").exists()
    assert (ROOT / "supabase" / "functions" / "_shared" / "prices.ts").exists()
    assert (ROOT / "supabase" / "functions" / "_shared" / "price_dispatch.ts").exists()


def test_no_settings_buttons_in_calendar_page_or_reminders() -> None:
    ui_ts = (ROOT / "supabase" / "functions" / "_shared" / "ui.ts").read_text(encoding="utf-8")
    cal_start = ui_ts.index("export function renderCalendarPage(")
    cal_end = ui_ts.index("export function renderRangeMenu(")
    cal_section = ui_ts[cal_start:cal_end]
    for forbidden in ["menu:settings", "menu:currencies", "menu:impacts", "menu:daily", "menu:reminder", "menu:timezone"]:
        assert forbidden not in cal_section, f"Calendar page must not contain settings button: {forbidden}"

    rem_start = ui_ts.index("export function formatPreNewsReminderMessage(")
    rem_end = ui_ts.index("export function renderSessionMenu(")
    rem_section = ui_ts[rem_start:rem_end]
    for forbidden in ["menu:settings", "menu:currencies", "menu:impacts", "menu:daily", "menu:reminder", "menu:timezone", "menu:session"]:
        assert forbidden not in rem_section, f"Pre-news reminder must not contain settings button: {forbidden}"


def test_dashboard_uses_single_settings_button() -> None:
    ui_ts = (ROOT / "supabase" / "functions" / "_shared" / "ui.ts").read_text(encoding="utf-8")
    dash_start = ui_ts.index("export function renderDashboard(")
    dash_end = ui_ts.index("export function renderNewsHubMenu(")
    dash_section = ui_ts[dash_start:dash_end]
    assert 'callback_data: "menu:settings"' in dash_section
    assert 'callback_data: "menu:news"' in dash_section
    for forbidden in ["menu:currencies", "menu:impacts", "menu:daily", "menu:reminder", "menu:timezone", "action:sync", "menu:help"]:
        assert forbidden not in dash_section, f"Dashboard should not contain {forbidden}"
    assert "Forex Factory" not in ui_ts and "فارکس فکتوری" not in ui_ts, "UI must not mention Forex Factory"
    ch_post_ts = (ROOT / "supabase" / "functions" / "_shared" / "channel_post.ts").read_text(encoding="utf-8")
    assert "Trade_CalenderBOT" in ch_post_ts and "ربات قیمت لحظه‌ای" in ch_post_ts
    assert "buttonStyle" in ch_post_ts
    assert "t.me/TimePrice7" in ui_ts[ui_ts.index("export function renderLivePricesView("):ui_ts.index("export function renderPriceSettingsMenu(")]


def test_new_v103_contracts() -> None:
    sql = (ROOT / "supabase" / "migrations" / "001_init.sql").read_text(encoding="utf-8")
    assert "market_quotes_cache" in sql
    assert "quiet_enabled" in sql and "quiet_scope" in sql

    prices_ts = (ROOT / "supabase" / "functions" / "_shared" / "prices.ts").read_text(encoding="utf-8")
    assert "fetchMarketQuotesCached" in prices_ts
    assert "نوبیتکس" not in prices_ts, "prices.ts must not expose نوبیتکس in asset/category names"
    assert '"TGJU"' not in prices_ts, "prices.ts must not expose TGJU label"

    ui_ts = (ROOT / "supabase" / "functions" / "_shared" / "ui.ts").read_text(encoding="utf-8")
    assert "renderAdminQuietView" in ui_ts
    assert "نوبیتکس" not in ui_ts and "TGJU" not in ui_ts

    html = (ROOT / "mini-app" / "index.html").read_text(encoding="utf-8")
    assert "Time Price" in html
    assert "نوبیتکس" not in html and "TGJU" not in html
    assert html.count("https://t.me/Trade_CalenderBOT") >= 2
    assert "https://t.me/TimePrice7" in html

    webhook_ts = (ROOT / "supabase" / "functions" / "telegram-webhook" / "index.ts").read_text(encoding="utf-8")
    assert 'startArg === "app"' in webhook_ts
    assert '"admin:quiet"' in webhook_ts
    assert "نوبیتکس" not in webhook_ts

    gradle = (ROOT / "android-app" / "android" / "app" / "build.gradle").read_text(encoding="utf-8")
    strings_xml = (ROOT / "android-app" / "android" / "app" / "src" / "main" / "res" / "values" / "strings.xml").read_text(encoding="utf-8")
    assert 'applicationId "com.timeprice.app"' in gradle
    assert "timeprice_release.jks" in gradle
    assert "<string name=\"app_name\">Time Price</string>" in strings_xml
    assert "timeprice7" not in gradle.lower() and "timeprice7" not in strings_xml.lower()

    assert "app_notifications" in sql and "notify_channel" in sql
    assert "renderAppInstallGuideView" in ui_ts and "app:guide" in ui_ts
    assert '"app:guide"' in webhook_ts and 'startArg === "app_guide"' in webhook_ts
    assert "withLoadingButton" in html and "app-splash" in html and "update-banner" in html
    assert "data-notify-ch" in html and "TimePriceNative" in html
    assert "safeUnicodeSlice" in ui_ts and "renderAdminUsersListView" in ui_ts
    tg_ts = (ROOT / "supabase" / "functions" / "_shared" / "telegram.ts").read_text(encoding="utf-8")
    assert "there is no text in the message to edit" in tg_ts


if __name__ == "__main__":
    test_callback_data_under_64_bytes()
    test_no_unsupported_html_attributes_in_ui()
    test_button_styles_valid()
    test_sql_schema_has_required_tables()
    test_price_callbacks_under_64_bytes()
    test_mini_app_html_and_api_present()
    test_no_settings_buttons_in_calendar_page_or_reminders()
    test_dashboard_uses_single_settings_button()
    test_new_v103_contracts()
    print("All contract tests passed!")
