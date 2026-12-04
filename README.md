# Swing Signals Desk

A beginner-friendly website for US stocks, in **English and বাংলা**.

- Search any of ~4,900 US stocks and see a traffic light: 🟢 looks good to buy, 🟡 wait, 🔴 don't buy now
- A simple plan for each stock: where to buy, the stop loss, the target, and how many shares fit your budget
- Today's top 3 to watch, with an honest history check of how the rule did in the past
- Heatmap of the 60 biggest companies, top gainers and losers, and market mood
- Charts with TradingView-style indicators (Supertrend BUY/SELL arrows, EMA, SMA, RSI)
- Expert details from the [day-trader skills](https://github.com/Jakeschincariol/day-trader-skill): technical rating, Time Machine simulation, risk check, order ticket, price alerts, news and Congress trades

> **Not financial advice.** The site reads public prices and does arithmetic. It cannot predict the future, and most short-term traders lose money. Orders are never placed for you: you place them yourself in your broker (for example Revolut).

## How it updates

A GitHub Actions workflow (`.github/workflows/update.yml`) runs every 30 minutes on weekdays from 13:00 to 21:30 UTC. It downloads fresh prices from Yahoo Finance, rebuilds the data and publishes the site to GitHub Pages. You can also run it any time from the **Actions** tab → **Update prices and deploy** → **Run workflow**.

If Yahoo can't be reached, the last saved data in `site/data` is published, with its timestamp shown at the top of the page.

## Setup (one time)

1. Push this project to a **public** repository (GitHub Pages is free for public repos).
2. On GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Open **Actions**, allow workflows if asked, and run **Update prices and deploy** once.
4. Your site will be at `https://<your-username>.github.io/<repo-name>/`.

GitHub turns off scheduled workflows in repositories with no activity for 60 days. If updates stop, re-enable the workflow on the Actions tab.

## Change the watchlist

Edit the `WATCH` list in `scripts/fetch_market.py` and the `WATCH` list in `scripts/build_site.py`, then commit. Those stocks always get the full chart and plan.

## Run it on your computer

```bash
pip install --upgrade pip   # Python 3.10+; no extra packages needed
mkdir -p mkt work
python scripts/fetch_market.py mkt all 400      # about 6–8 minutes
python scripts/build_site.py mkt work site/data
cd site && python -m http.server 8000           # open http://localhost:8000
```

## Project layout

| Path | What it is |
| --- | --- |
| `site/` | The website (`index.html`, `app.js`, `i18n.js` with English and Bangla text) and its data |
| `scripts/fetch_market.py` | Downloads the stock list, daily candles and closing prices from Yahoo Finance |
| `scripts/indicators.py` | Supertrend, EMA/SMA, RSI, MACD, ADX, Bollinger, TradingView-style rating, Time Machine |
| `scripts/build_site.py` | Builds the traffic lights, plans, top 3, history check, heatmap and movers |
| `.github/workflows/update.yml` | Scheduled update and GitHub Pages deploy |

## Credits

Charts by [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts) (Apache 2.0). News and Congress tracking use the [day-trader-skill](https://github.com/Jakeschincariol/day-trader-skill) tools (MIT), downloaded at build time. Market data from Yahoo Finance (free and unofficial; may be delayed).

---

## বাংলায়

**সুইং সিগন্যাল ডেস্ক** — নতুনদের জন্য আমেরিকান শেয়ারের সহজ একটা ওয়েবসাইট, ইংরেজি আর বাংলায়।

- প্রায় ৪,৯০০ আমেরিকান শেয়ার খুঁজুন, আর দেখুন সিগন্যাল: 🟢 কেনার জন্য ভালো, 🟡 অপেক্ষা করুন, 🔴 এখন কিনবেন না
- প্রতিটি শেয়ারের সহজ প্ল্যান: কোথায় কিনবেন, স্টপ লস, টার্গেট, আর আপনার বাজেটে কয়টা শেয়ার
- আজ যে ৩টি শেয়ারে চোখ রাখবেন, সাথে আগের ফলাফলের সৎ হিসাব
- সবচেয়ে বড় ৬০টি কোম্পানির হিটম্যাপ, আজকের সবচেয়ে বেশি ওঠা-নামা শেয়ার

**এটা বিনিয়োগের পরামর্শ নয়।** সাইটটা শুধু বাজারের দাম পড়ে হিসাব করে, ভবিষ্যৎ বলতে পারে না। অর্ডার আপনাকে নিজেই Revolut-এ দিতে হবে।

**একবার যা করতে হবে:** রিপোজিটরিটা public রাখুন → **Settings → Pages → Source: GitHub Actions** বেছে নিন → **Actions** ট্যাবে গিয়ে **Update prices and deploy** একবার চালান। এরপর আমেরিকার বাজার খোলা থাকলে প্রায় প্রতি ৩০ মিনিটে সাইট নিজে থেকেই আপডেট হবে।
