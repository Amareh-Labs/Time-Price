<div align="center">

<img src="./docs/cover.jpg" alt="Time Price — Amareh Labs" width="760" />

# Time Price — دستیار زنده بازارهای مالی

**اپلیکیشن سبک اندروید، مینی‌اپ شیشه‌ای و ربات تلگرام برای رصد لحظه‌ای طلا، سکه، ارز، رمزارز، فارکس و سهام آمریکا — کاملاً بدون نیاز به فیلترشکن.**

[![Latest Release](https://img.shields.io/github/v/release/Amareh-Labs/Time-Price?label=Download%20APK&color=f9d824&style=for-the-badge)](https://github.com/Amareh-Labs/Time-Price/releases/latest)
[![Telegram Bot](https://img.shields.io/badge/Telegram-@Trade__CalenderBOT-0d0d0d?style=for-the-badge&logo=telegram)](https://t.me/Trade_CalenderBOT)
[![Telegram Channel](https://img.shields.io/badge/Channel-@TimePrice7-1b3a1e?style=for-the-badge&logo=telegram)](https://t.me/TimePrice7)

</div>

---

## معرفی پروژه

**Time Price** محصولی از استودیو **Amareh Labs** است که نرخ لحظه‌ای بیش از **۷۰ نماد بازار داخلی و جهانی**، تقویم اقتصادی، هشدارهای سشن معاملاتی، تارگت‌های قیمتی و ماشین‌حساب‌های مالی را یک‌جا و با اینترنت عادی (بدون فیلترشکن) روی گوشی شما می‌آورد.

## امکانات کلیدی

- **تابلوی زنده و کاستوم قیمت‌ها**: نرخ لحظه‌ای طلا، سکه، ارز آزاد، رمزارزهای تومانی و دلاری، جفت‌ارزهای فارکس، شاخص دلار و سهام آمریکا با کش اشتراکی ۳۰ ثانیه‌ای سمت سرور.
- **کارکرد کامل بدون فیلترشکن**: دسترسی مستقیم و پرسرعت اپلیکیشن اندروید (`~1.2 MB`) بدون نیاز به VPN.
- **تقویم اقتصادی و هشدار سشن‌ها**: فیلتر ارزها و درجه اهمیت خبرها، یادآور قبل از خبر، ثبت عدد واقعی (`Actual`) و تایمر شروع/پایان سشن‌های معاملاتی.
- **هشدار تارگت قیمت و انتخاب محل اعلان**: تعیین قیمت هدف و انتخاب محل دریافت هشدارها در **خود اپلیکیشن**، **ربات تلگرام** یا **هر دو هم‌زمان**.
- **ماشین‌حساب و رادار حباب**: محاسبه‌گر خرید طلای زینتی و آبشده (اجرت، سود و مالیات)، رادار لحظه‌ای حباب سکه و اختلاف تتر، و مبدل چندارزی.
- **همگام‌سازی یکپارچه با ربات تلگرام**: اتصال حساب ربات [`@Trade_CalenderBOT`](https://t.me/Trade_CalenderBOT) به اپلیکیشن تنها با یک کد یک‌بارمصرف + سیستم اطلاع‌رسانی خودکار آپدیت‌های جدید داخل اپ.

## دانلود و نصب نسخه اندروید (APK)

1. به بخش **[Releases](https://github.com/Amareh-Labs/Time-Price/releases/latest)** بروید و فایل **`TimePrice_v1.0.4.apk`** را دانلود و نصب کنید (یا مستقیم از دستور `/app` در [`@Trade_CalenderBOT`](https://t.me/Trade_CalenderBOT?start=app) دریافت نمایید).
2. در اپلیکیشن **Time Price** وارد تب **«⚙️ تنظیمات»** شوید.
3. برای همگام‌سازی لیست قیمت‌ها، سشن و هشدارها با تلگرام، کد یک‌بارمصرف را از `/app` در ربات گرفته و در بخش کد اتصال وارد کنید.

## معماری و ساختار مخزن

- `android-app/` — پوسته بومی اندروید (`Java` + `WebViewAssetLoader` + Notification Channel و پل ارتباطی بومی)
- `mini-app/` — رابط کاربری واکنش‌گرا و شیشه‌ای (`Time Price` Web / Mini App / Android UI)
- `supabase/functions/` — توابع Edge Functions (`telegram-webhook`, `cron-worker`, `mini-app`) و ماژول‌های مشترک
- `supabase/migrations/` — اسکیمای دیتابیس PostgreSQL و کش اشتراکی قیمت‌ها
- `scripts/` & `tests/` — اسکریپت‌های استقرار، بررسی سلامت سرور و تست‌های قرارداد

---

<div align="center">
Built with precision by <strong>Amareh Labs</strong> • <a href="https://github.com/Amareh-Labs">GitHub</a> • <a href="https://t.me/Amareh_Labs">Telegram</a>
</div>
