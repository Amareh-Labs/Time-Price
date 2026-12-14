"""
Deploy and configure the Forex Factory Telegram Bot on Supabase.

Reads credentials from environment variables (or .env in repo root):
  SUPABASE_ACCESS_TOKEN
  SUPABASE_PROJECT_REF
  TELEGRAM_BOT_TOKEN
  TELEGRAM_WEBHOOK_SECRET (optional, generated deterministically from bot token if omitted)
  CRON_SECRET (optional, generated deterministically if omitted)
"""

import hashlib
import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.request
import uuid

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ROOT = pathlib.Path(__file__).resolve().parent.parent


def load_dotenv() -> None:
    env_path = ROOT / ".env"
    if not env_path.exists():
        return
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip())


def api_request(url: str, method: str = "GET", headers: dict | None = None, body: bytes | None = None):
    for attempt in range(3):
        req = urllib.request.Request(url, data=body, method=method, headers=headers or {})
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                return resp.status, raw
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"HTTP {e.code} on {method} {url}: {raw}") from e
        except Exception:
            if attempt == 2:
                raise
            time.sleep(1.5)


def run_sql(ref: str, token: str, sql: str) -> str:
    url = f"https://api.supabase.com/v1/projects/{ref}/database/query"
    _, raw = api_request(
        url,
        method="POST",
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "User-Agent": "ff-bot-deployer/1.0",
        },
        body=json.dumps({"query": sql}).encode("utf-8"),
    )
    return raw


def set_secrets(ref: str, token: str, secrets: dict[str, str]) -> None:
    url = f"https://api.supabase.com/v1/projects/{ref}/secrets"
    payload = [{"name": k, "value": v} for k, v in secrets.items()]
    api_request(
        url,
        method="POST",
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "User-Agent": "ff-bot-deployer/1.0",
        },
        body=json.dumps(payload).encode("utf-8"),
    )


def build_multipart(metadata: dict, files: list[tuple[str, pathlib.Path]]) -> tuple[bytes, str]:
    boundary = f"----WebKitFormBoundary{uuid.uuid4().hex}"
    chunks: list[bytes] = []

    def add_field(name: str, value: bytes, filename: str | None = None, content_type: str | None = None):
        chunks.append(f"--{boundary}\r\n".encode("utf-8"))
        disp = f'Content-Disposition: form-data; name="{name}"'
        if filename is not None:
            disp += f'; filename="{filename}"'
        chunks.append((disp + "\r\n").encode("utf-8"))
        if content_type:
            chunks.append(f"Content-Type: {content_type}\r\n".encode("utf-8"))
        chunks.append(b"\r\n")
        chunks.append(value)
        chunks.append(b"\r\n")

    add_field("metadata", json.dumps(metadata).encode("utf-8"), content_type="application/json")
    for rel_path, disk_path in files:
        add_field(
            "file",
            disk_path.read_bytes(),
            filename=rel_path.replace("\\", "/"),
            content_type="application/typescript",
        )

    chunks.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def deploy_function(ref: str, token: str, slug: str, verify_jwt: bool) -> dict:
    shared_dir = ROOT / "supabase" / "functions" / "_shared"
    func_entry = ROOT / "supabase" / "functions" / slug / "index.ts"
    files: list[tuple[str, pathlib.Path]] = [
        (f"supabase/functions/{slug}/index.ts", func_entry),
    ]
    for p in sorted(shared_dir.glob("*.ts")):
        files.append((f"supabase/functions/_shared/{p.name}", p))

    metadata = {
        "entrypoint_path": f"supabase/functions/{slug}/index.ts",
        "name": slug,
        "verify_jwt": verify_jwt,
    }
    body, content_type = build_multipart(metadata, files)
    url = f"https://api.supabase.com/v1/projects/{ref}/functions/deploy?slug={slug}"
    _, raw = api_request(
        url,
        method="POST",
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": content_type,
            "User-Agent": "ff-bot-deployer/1.0",
        },
        body=body,
    )
    return json.loads(raw)


def setup_pg_cron(ref: str, token: str, cron_secret: str) -> None:
    fn_url = f"https://{ref}.supabase.co/functions/v1/cron-worker"
    escaped_secret = cron_secret.replace("'", "''")
    sql = f"""
do $$
begin
  if exists (select 1 from cron.job where jobname = 'ff-calendar-cron-worker') then
    perform cron.unschedule('ff-calendar-cron-worker');
  end if;
end $$;

select cron.schedule(
  'ff-calendar-cron-worker',
  '* * * * *',
  $$
  select net.http_post(
    url := '{fn_url}',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', '{escaped_secret}'
    ),
    body := '{{}}'::jsonb
  );
  $$
);
"""
    run_sql(ref, token, sql)


def configure_telegram(bot_token: str, webhook_url: str, webhook_secret: str) -> None:
    commands = [
        {"command": "start", "description": "داشبورد اصلی ربات"},
        {"command": "today", "description": "اخبار اقتصادی امروز"},
        {"command": "tomorrow", "description": "اخبار اقتصادی فردا"},
        {"command": "yesterday", "description": "اخبار اقتصادی دیروز"},
        {"command": "week", "description": "تقویم اقتصادی این هفته"},
        {"command": "nextweek", "description": "تقویم اقتصادی هفته آینده"},
        {"command": "range", "description": "انتخاب بازه زمانی و روزهای قبل"},
        {"command": "session", "description": "تنظیم سشن معاملاتی و هشدار شروع/پایان"},
        {"command": "prices", "description": "قیمت لحظه‌ای طلا، ارز، فارکس و رمزارز"},
        {"command": "alerts", "description": "هشدار رسیدن به قیمت دلخواه"},
        {"command": "app", "description": "اپلیکیشن اندروید، کد اتصال و دانلود APK"},
        {"command": "settings", "description": "تنظیمات ربات"},
        {"command": "help", "description": "راهنمای ساده ربات"},
    ]
    api_request(
        f"https://api.telegram.org/bot{bot_token}/setMyCommands",
        method="POST",
        headers={"Content-Type": "application/json"},
        body=json.dumps({"commands": commands}).encode("utf-8"),
    )
    api_request(
        f"https://api.telegram.org/bot{bot_token}/setWebhook",
        method="POST",
        headers={"Content-Type": "application/json"},
        body=json.dumps({
            "url": webhook_url,
            "secret_token": webhook_secret,
            "allowed_updates": ["message", "callback_query", "chat_join_request", "inline_query"],
            "drop_pending_updates": False,
        }).encode("utf-8"),
    )
    try:
        api_request(
            f"https://api.telegram.org/bot{bot_token}/setMySettings",
            method="POST",
            headers={"Content-Type": "application/json"},
            body=json.dumps({
                "supports_inline_queries": True,
                "inline_query_placeholder": "تومان، تتر، طلا، دلار، فارکس، سهام...",
            }).encode("utf-8"),
        )
        print("    Telegram Inline Mode enabled via setMySettings.")
    except Exception as exc:
        print(f"    Warning: setMySettings skipped ({exc})")


def main() -> int:
    load_dotenv()
    sbp = os.environ.get("SUPABASE_ACCESS_TOKEN", "").strip()
    ref = os.environ.get("SUPABASE_PROJECT_REF", "").strip()
    bot_token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()

    if not sbp or not ref or not bot_token:
        print("Missing SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF, or TELEGRAM_BOT_TOKEN", file=sys.stderr)
        return 1

    webhook_secret = os.environ.get("TELEGRAM_WEBHOOK_SECRET", "").strip() or hashlib.sha256(
        f"wh:{ref}:{bot_token}".encode()
    ).hexdigest()[:32]
    cron_secret = os.environ.get("CRON_SECRET", "").strip() or hashlib.sha256(
        f"cron:{ref}:{bot_token}".encode()
    ).hexdigest()[:32]

    print("1/6 Running SQL migration 001_init.sql...")
    sql = (ROOT / "supabase" / "migrations" / "001_init.sql").read_text(encoding="utf-8")
    run_sql(ref, sbp, sql)
    print("    Migration applied.")

    print("2/7 Setting Edge Function secrets...")
    secrets_payload = {
        "TELEGRAM_BOT_TOKEN": bot_token,
        "TELEGRAM_WEBHOOK_SECRET": webhook_secret,
        "CRON_SECRET": cron_secret,
    }
    mini_app_url = os.environ.get("MINI_APP_URL", "").strip()
    if mini_app_url:
        secrets_payload["MINI_APP_URL"] = mini_app_url
    set_secrets(ref, sbp, secrets_payload)
    print("    Secrets configured.")

    print("3/7 Deploying telegram-webhook Edge Function...")
    res_wh = deploy_function(ref, sbp, "telegram-webhook", verify_jwt=False)
    print(f"    Deployed telegram-webhook (version={res_wh.get('version')}, status={res_wh.get('status')})")

    print("4/7 Deploying cron-worker Edge Function...")
    res_cron = deploy_function(ref, sbp, "cron-worker", verify_jwt=False)
    print(f"    Deployed cron-worker (version={res_cron.get('version')}, status={res_cron.get('status')})")

    print("5/7 Deploying mini-app API Edge Function...")
    res_mini = deploy_function(ref, sbp, "mini-app", verify_jwt=False)
    print(f"    Deployed mini-app (version={res_mini.get('version')}, status={res_mini.get('status')})")

    print("6/7 Scheduling pg_cron minute worker...")
    setup_pg_cron(ref, sbp, cron_secret)
    print("    pg_cron job scheduled (* * * * *).")

    webhook_url = f"https://{ref}.supabase.co/functions/v1/telegram-webhook"
    print(f"7/7 Configuring Telegram commands & webhook -> {webhook_url}")
    configure_telegram(bot_token, webhook_url, webhook_secret)
    api_request(
        f"https://api.telegram.org/bot{bot_token}/setChatMenuButton",
        method="POST",
        headers={"Content-Type": "application/json"},
        body=json.dumps({"menu_button": {"type": "commands"}}).encode("utf-8"),
    )
    print("    Telegram bottom-left menu button set to commands (/).")
    print("    Telegram webhook & commands configured.")

    print("\nTriggering initial cron-worker sync...")
    _, cron_out = api_request(
        f"https://{ref}.supabase.co/functions/v1/cron-worker",
        method="POST",
        headers={"Content-Type": "application/json", "x-cron-secret": cron_secret},
        body=b"{}",
    )
    print("Initial sync result:", cron_out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
