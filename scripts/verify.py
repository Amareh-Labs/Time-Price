"""Verify live Supabase deployment, Forex Factory sync data, pg_cron, and Telegram webhook."""

import json
import os
import sys
import urllib.request

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")


def req_json(url: str, method: str = "GET", headers: dict | None = None, body: bytes | None = None):
    r = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    with urllib.request.urlopen(r, timeout=20) as resp:
        return resp.status, json.loads(resp.read().decode("utf-8"))


def main() -> int:
    sbp = os.environ["SUPABASE_ACCESS_TOKEN"]
    ref = os.environ["SUPABASE_PROJECT_REF"]
    bot_token = os.environ["TELEGRAM_BOT_TOKEN"]

    def sql(q: str):
        _, data = req_json(
            f"https://api.supabase.com/v1/projects/{ref}/database/query",
            method="POST",
            headers={
                "Authorization": f"Bearer {sbp}",
                "Content-Type": "application/json",
                "User-Agent": "ff-bot-verify/1.0",
            },
            body=json.dumps({"query": q}).encode("utf-8"),
        )
        return data

    print("1. Checking Telegram getWebhookInfo...")
    _, wh = req_json(f"https://api.telegram.org/bot{bot_token}/getWebhookInfo")
    print("   Webhook:", json.dumps(wh, ensure_ascii=False))

    print("2. Checking Telegram getMyCommands...")
    _, cmds = req_json(f"https://api.telegram.org/bot{bot_token}/getMyCommands")
    print("   Commands count:", len(cmds.get("result", [])))

    print("3. Checking telegram-webhook Edge Function health...")
    st, health = req_json(f"https://{ref}.supabase.co/functions/v1/telegram-webhook")
    print("   Health:", st, health)

    print("4. Checking calendar_sync_state...")
    sync_state = sql("SELECT * FROM public.calendar_sync_state;")
    print("   Sync state:", json.dumps(sync_state, ensure_ascii=False))

    print("5. Checking synced economic_events summary...")
    summary = sql(
        "SELECT source, impact, count(*) AS cnt "
        "FROM public.economic_events GROUP BY source, impact ORDER BY source, impact;"
    )
    print("   Events breakdown:", json.dumps(summary, ensure_ascii=False))

    today_sample = sql(
        "SELECT currency, impact, title, event_time_utc AT TIME ZONE 'Asia/Tehran' AS tehran_time, "
        "actual, forecast, previous, is_time_masked "
        "FROM public.economic_events "
        "WHERE (event_time_utc AT TIME ZONE 'Asia/Tehran')::date = (now() AT TIME ZONE 'Asia/Tehran')::date "
        "ORDER BY event_time_utc ASC LIMIT 12;"
    )
    print("   Today (Tehran) events sample:", json.dumps(today_sample, ensure_ascii=False, indent=2))

    print("6. Checking pg_cron job...")
    cron_jobs = sql("SELECT jobid, jobname, schedule, active FROM cron.job;")
    print("   Cron jobs:", json.dumps(cron_jobs, ensure_ascii=False))

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
