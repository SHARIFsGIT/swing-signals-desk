"""Step 1: every US-listed stock from Yahoo's screener -> screener.json
Step 2: full 2-year daily candles for the most traded stocks + watchlist -> bars/<SYM>.json
Step 3: 6-month daily closes (spark) for all the rest -> spark.json
Usage: fetch_market.py OUTDIR [screener|bars|spark|intraday|all] [N_TIER_A] [EXTRA,SYMBOLS]
The watchlist below is always included; edit it to follow your own stocks."""
import json, os, sys, time, urllib.request, http.cookiejar, urllib.parse

OUT = sys.argv[1]
STEP = sys.argv[2] if len(sys.argv) > 2 else "all"
NA = int(sys.argv[3]) if len(sys.argv) > 3 else 400
WATCH = ["NVDA", "TSLA", "ORCL", "CBRS", "ANT", "AAPL", "MSFT", "AMZN", "META", "GOOGL", "AMD", "SPY", "QQQ"]
MAJOR = {"NMS", "NGM", "NCM", "NYQ", "ASE", "PCX", "BTS", "NAS"}
os.makedirs(f"{OUT}/bars", exist_ok=True)

cj = http.cookiejar.CookieJar()
OP = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
OP.addheaders = [("User-Agent", "Mozilla/5.0")]


def crumb():
    try:
        OP.open("https://fc.yahoo.com", timeout=15)
    except Exception:
        pass
    return OP.open("https://query2.finance.yahoo.com/v1/test/getcrumb", timeout=15).read().decode()


def getj(url, data=None, tries=6):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"} if data else {})
            with OP.open(req, timeout=40) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503) and k < tries - 1:
                time.sleep(20 * (k + 1)); continue
            raise
        except Exception:
            if k < tries - 1:
                time.sleep(3); continue
            raise


KEEP = ["symbol", "longName", "shortName", "regularMarketPrice", "regularMarketChangePercent", "regularMarketPreviousClose",
        "regularMarketVolume", "averageDailyVolume3Month", "marketCap", "exchange", "fullExchangeName", "fiftyDayAverage",
        "twoHundredDayAverage", "fiftyTwoWeekHigh", "fiftyTwoWeekLow", "earningsTimestamp", "isEarningsDateEstimate",
        "averageAnalystRating", "preMarketPrice", "preMarketChangePercent", "preMarketTime", "marketState", "regularMarketTime",
        "quoteType", "sector" , "industry"]


def screener():
    c = crumb()
    rows, off, total = [], 0, None
    while total is None or off < total:
        q = {"size": 250, "offset": off, "sortField": "intradaymarketcap", "sortType": "DESC", "quoteType": "EQUITY",
             "query": {"operator": "AND", "operands": [{"operator": "eq", "operands": ["region", "us"]},
                                                      {"operator": "gt", "operands": ["intradayprice", 1]}]},
             "userId": "", "userIdType": "guid"}
        r = getj(f"https://query2.finance.yahoo.com/v1/finance/screener?crumb={c}&lang=en-US&region=US&formatted=false",
                 data=json.dumps(q).encode())
        res = r["finance"]["result"][0]
        total = res.get("total", 0)
        qs = res.get("quotes", [])
        if not qs:
            break
        rows += [{k: x.get(k) for k in KEEP} for x in qs]
        off += 250
        time.sleep(1.5)
    seen, out = set(), []
    for x in rows:
        if x["symbol"] in seen or x.get("exchange") not in MAJOR:
            continue
        seen.add(x["symbol"]); out.append(x)
    # make sure the watchlist is there (ETFs and new listings)
    missing = [s for s in WATCH if s not in seen]
    if missing:
        r = getj(f"https://query2.finance.yahoo.com/v7/finance/quote?symbols={','.join(missing)}&crumb={c}")
        for x in r.get("quoteResponse", {}).get("result", []):
            out.append({k: x.get(k) for k in KEEP})
    json.dump({"fetched": time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime()), "total_seen": len(rows), "stocks": out},
              open(f"{OUT}/screener.json", "w"))
    print("screener", len(rows), "rows,", len(out), "on major exchanges")


def tier_a():
    sc = json.load(open(f"{OUT}/screener.json"))["stocks"]
    liq = [x for x in sc if (x.get("regularMarketPrice") or 0) >= 5 and x.get("averageDailyVolume3Month")]
    liq.sort(key=lambda x: -(x["regularMarketPrice"] * x["averageDailyVolume3Month"]))
    syms = [x["symbol"] for x in liq[:NA]]
    for s in WATCH:
        if s not in syms:
            syms.append(s)
    return syms


def bars():
    syms = tier_a()
    done = 0
    for s in syms:
        path = f"{OUT}/bars/{s}.json"
        if os.path.exists(path):
            continue
        ys = s.replace(".", "-")
        try:
            j = getj(f"https://query2.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(ys)}?range=2y&interval=1d")
            json.dump(j["chart"]["result"][0], open(path, "w"))
            done += 1
        except Exception as e:
            print("bars fail", s, str(e)[:80])
        time.sleep(0.3)
    print("bars", done, "new of", len(syms))


def spark():
    sc = json.load(open(f"{OUT}/screener.json"))["stocks"]
    a = set(tier_a())
    rest = [x["symbol"] for x in sc if x["symbol"] not in a]
    out = {}
    for i in range(0, len(rest), 20):
        chunk = rest[i:i + 20]
        q = ",".join(urllib.parse.quote(s.replace(".", "-")) for s in chunk)
        try:
            j = getj(f"https://query2.finance.yahoo.com/v7/finance/spark?symbols={q}&range=6mo&interval=1d")
            for r in j.get("spark", {}).get("result", []):
                resp = (r.get("response") or [{}])[0]
                ts = resp.get("timestamp") or []
                cl = ((resp.get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
                sym = r.get("symbol", "").replace("-", ".")
                out[sym] = [[t, round(c, 3)] for t, c in zip(ts, cl) if c is not None]
        except Exception as e:
            print("spark fail", i, str(e)[:80])
        time.sleep(0.3)
    json.dump(out, open(f"{OUT}/spark.json", "w"))
    print("spark", len(out), "of", len(rest))


def intraday():
    """Today's 5-minute bars for the watchlist, the morning top 3, SPY and QQQ (seeds the live chart)."""
    os.makedirs(f"{OUT}/intraday", exist_ok=True)
    syms = list(WATCH)
    try:
        syms += [x for x in json.load(open(f"{OUT}/top3_morning.json")).get("top3", []) if x not in syms]
    except Exception:
        pass
    extra = sys.argv[4].split(",") if len(sys.argv) > 4 and sys.argv[4] else []
    syms += [x for x in extra if x not in syms]
    n = 0
    for s in syms:
        try:
            j = getj(f"https://query2.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(s.replace('.', '-'))}?range=1d&interval=5m")
            json.dump(j["chart"]["result"][0], open(f"{OUT}/intraday/{s}.json", "w"))
            n += 1
        except Exception as e:
            print("intraday fail", s, str(e)[:80])
        time.sleep(0.3)
    print("intraday", n, "of", len(syms))


if STEP in ("screener", "all"):
    screener()
if STEP in ("bars", "all"):
    bars()
if STEP in ("spark", "all"):
    spark()
if STEP in ("intraday", "all"):
    intraday()
