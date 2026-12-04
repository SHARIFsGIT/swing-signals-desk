"""Shared indicator code for Swing Signals Desk (also runnable on its own for the 11-stock desk).
Daily bars from Yahoo; TradingView-style indicators and technical rating;
Supertrend buy/sell markers with a backtest; the scanner's daily setups;
an exit plan; a 10,000-run time machine; earnings from Yahoo; news and
Congress trades from the day-trader-skill tools. Education only."""
import json, sys, time, random, urllib.request, http.cookiejar, datetime as dt

OUT = None   # set by main() when run as a script
WORK = "."   # folder holding news.json, ptr_rows.jsonl
SYMBOLS = ["NVDA", "TSLA", "ORCL", "CBRS", "ANT", "AAPL", "MSFT", "AMZN", "META", "GOOGL", "AMD"]

cj = http.cookiejar.CookieJar()
OP = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
OP.addheaders = [("User-Agent", "Mozilla/5.0")]


def get(url):
    with OP.open(url, timeout=30) as r:
        return json.load(r)


def fetch_bars(sym):
    err = None
    for host in ("query2", "query1"):
        try:
            j = get(f"https://{host}.finance.yahoo.com/v8/finance/chart/{sym}?range=2y&interval=1d")
            res = j["chart"]["result"][0]
            q, meta = res["indicators"]["quote"][0], res["meta"]
            bars = []
            for i, t in enumerate(res["timestamp"]):
                o, h, l, c, v = (q[k][i] for k in ("open", "high", "low", "close", "volume"))
                if None in (o, h, l, c):
                    continue
                d = dt.datetime.fromtimestamp(t + meta.get("gmtoffset", 0), dt.timezone.utc).strftime("%Y-%m-%d")
                bars.append([d, round(o, 4), round(h, 4), round(l, 4), round(c, 4), int(v or 0)])
            return meta, bars
        except Exception as e:
            err = e
            time.sleep(1)
    raise RuntimeError(f"{sym}: {err}")


CRUMB = None


def fetch_fundamentals(sym):
    global CRUMB
    try:
        if CRUMB is None:
            try:
                OP.open("https://fc.yahoo.com", timeout=15)
            except Exception:
                pass
            CRUMB = OP.open("https://query2.finance.yahoo.com/v1/test/getcrumb", timeout=15).read().decode()
        j = get(f"https://query2.finance.yahoo.com/v10/finance/quoteSummary/{sym}?modules=calendarEvents,earnings,financialData&crumb={CRUMB}")
        r = j["quoteSummary"]["result"][0]
    except Exception as e:
        return {"error": str(e)[:120]}
    out = {}
    ce = (r.get("calendarEvents") or {}).get("earnings") or {}
    dates = [x.get("fmt") for x in ce.get("earningsDate", []) if x.get("fmt")]
    out["next_earnings"] = dates[0] if dates else None
    out["earnings_estimated"] = bool(ce.get("isEarningsDateEstimate"))
    eps = ((r.get("earnings") or {}).get("earningsChart") or {}).get("quarterly", [])
    out["eps"] = [{"q": x.get("date"), "actual": (x.get("actual") or {}).get("raw"), "est": (x.get("estimate") or {}).get("raw"),
                   "surprise": x.get("surprisePct"), "reported": (x.get("reportedDate") or {}).get("fmt")} for x in eps]
    rev = ((r.get("earnings") or {}).get("financialsChart") or {}).get("quarterly", [])
    out["revenue"] = [{"q": x.get("date"), "rev": (x.get("revenue") or {}).get("raw"), "earn": (x.get("earnings") or {}).get("raw")} for x in rev]
    fd = r.get("financialData") or {}
    def raw(k):
        return (fd.get(k) or {}).get("raw") if isinstance(fd.get(k), dict) else None
    out["analysts"] = {"key": fd.get("recommendationKey"), "mean": raw("recommendationMean"), "n": raw("numberOfAnalystOpinions"),
                       "target_mean": raw("targetMeanPrice"), "target_low": raw("targetLowPrice"), "target_high": raw("targetHighPrice")}
    out["growth"] = {"revenue": raw("revenueGrowth"), "earnings": raw("earningsGrowth"), "gross_margin": raw("grossMargins"),
                     "op_margin": raw("operatingMargins"), "profit_margin": raw("profitMargins")}
    return out


# ---------- indicators ----------
def sma(x, n):
    out, s = [None] * len(x), 0.0
    for i, v in enumerate(x):
        s += v
        if i >= n:
            s -= x[i - n]
        if i >= n - 1:
            out[i] = s / n
    return out


def ema(x, n, start=0):
    out, k, e = [None] * len(x), 2 / (n + 1), None
    for i in range(start, len(x)):
        if i == start + n - 1:
            e = sum(x[start:start + n]) / n
        elif i >= start + n:
            e = x[i] * k + e * (1 - k)
        out[i] = e
    return out


def rma(x, n, start=0):  # Wilder smoothing
    out, a = [None] * len(x), None
    for i in range(start, len(x)):
        if i == start + n - 1:
            a = sum(x[start:start + n]) / n
        elif i >= start + n:
            a = (a * (n - 1) + x[i]) / n
        out[i] = a
    return out


def rsi(c, n=14):
    g = [0.0] + [max(c[i] - c[i - 1], 0) for i in range(1, len(c))]
    l = [0.0] + [max(c[i - 1] - c[i], 0) for i in range(1, len(c))]
    ag, al = rma(g, n, 1), rma(l, n, 1)
    return [None if ag[i] is None else (100.0 if al[i] == 0 else 100 - 100 / (1 + ag[i] / al[i])) for i in range(len(c))]


def stdev(x, n, m):
    out = [None] * len(x)
    for i in range(n - 1, len(x)):
        w = x[i - n + 1:i + 1]
        out[i] = (sum((v - m[i]) ** 2 for v in w) / n) ** .5
    return out


def first_valid(x):
    return next((i for i, v in enumerate(x) if v is not None), len(x))


def indicators(o, h, l, c, v):
    n = len(c)
    I = {}
    for p in (10, 20, 30, 50, 100, 200):
        I[f"sma{p}"] = sma(c, p)
        I[f"ema{p}"] = ema(c, p)
    I["ema9"], I["ema21"] = ema(c, 9), ema(c, 21)
    I["rsi"] = rsi(c)
    e12, e26 = ema(c, 12), ema(c, 26)
    macd = [None if a is None or b is None else a - b for a, b in zip(e12, e26)]
    fv = first_valid(macd)
    sig = ema([0 if m is None else m for m in macd], 9, fv) if fv < n else [None] * n
    I["macd"], I["macd_sig"] = macd, sig
    I["macd_hist"] = [None if a is None or b is None else a - b for a, b in zip(macd, sig)]
    tr = [h[0] - l[0]] + [max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1])) for i in range(1, n)]
    I["atr"] = rma(tr, 14)
    m20 = I["sma20"]
    sd = stdev(c, 20, m20)
    I["bb_up"] = [None if m is None else m + 2 * s for m, s in zip(m20, sd)]
    I["bb_lo"] = [None if m is None else m - 2 * s for m, s in zip(m20, sd)]
    # Supertrend (ATR 10, factor 3), as TradingView's built-in
    atr10 = rma(tr, 10)
    st, dirn = [None] * n, [None] * n
    fu = fl = None
    for i in range(n):
        if atr10[i] is None:
            continue
        hl2 = (h[i] + l[i]) / 2
        bu, bl = hl2 + 3 * atr10[i], hl2 - 3 * atr10[i]
        if fu is None:
            fu, fl, d = bu, bl, 1
        else:
            fu = bu if (bu < fu or c[i - 1] > fu) else fu
            fl = bl if (bl > fl or c[i - 1] < fl) else fl
            pd = dirn[i - 1]
            if pd == 1:
                d = -1 if c[i] < fl else 1
            else:
                d = 1 if c[i] > fu else -1
        dirn[i] = d
        st[i] = fl if d == 1 else fu
    I["st"], I["st_dir"] = st, dirn
    # Stochastic RSI (14,14,3,3)
    r = I["rsi"]
    srsi = [None] * n
    for i in range(n):
        w = [x for x in r[max(0, i - 13):i + 1] if x is not None]
        if len(w) == 14:
            lo, hi = min(w), max(w)
            srsi[i] = 0 if hi == lo else (r[i] - lo) / (hi - lo) * 100
    fs = first_valid(srsi)
    k = [None] * n
    for i in range(fs + 2, n):
        k[i] = sum(srsi[i - 2:i + 1]) / 3
    d_ = [None] * n
    for i in range(fs + 4, n):
        d_[i] = sum(k[i - 2:i + 1]) / 3
    I["stoch_k"], I["stoch_d"] = k, d_
    # ADX / DI (14)
    up = [0.0] + [h[i] - h[i - 1] for i in range(1, n)]
    dn = [0.0] + [l[i - 1] - l[i] for i in range(1, n)]
    pdm = [u if u > d2 and u > 0 else 0.0 for u, d2 in zip(up, dn)]
    mdm = [d2 if d2 > u and d2 > 0 else 0.0 for u, d2 in zip(up, dn)]
    atr14 = rma(tr, 14, 1)
    sp, sm = rma(pdm, 14, 1), rma(mdm, 14, 1)
    pdi = [None if a is None or not a else 100 * p / a for p, a in zip(sp, atr14)]
    mdi = [None if a is None or not a else 100 * m / a for m, a in zip(sm, atr14)]
    dx = [None if p is None or (p + m) == 0 else 100 * abs(p - m) / (p + m) for p, m in zip(pdi, mdi)]
    fdx = first_valid(dx)
    I["adx"] = rma([0 if x is None else x for x in dx], 14, fdx) if fdx < n else [None] * n
    I["pdi"], I["mdi"] = pdi, mdi
    # CCI 20, Williams %R 14, Momentum 10, Awesome Oscillator
    tp = [(a + b + cc) / 3 for a, b, cc in zip(h, l, c)]
    tps = sma(tp, 20)
    cci = [None] * n
    for i in range(19, n):
        md = sum(abs(x - tps[i]) for x in tp[i - 19:i + 1]) / 20
        cci[i] = 0 if md == 0 else (tp[i] - tps[i]) / (0.015 * md)
    I["cci"] = cci
    wr = [None] * n
    for i in range(13, n):
        hh, ll = max(h[i - 13:i + 1]), min(l[i - 13:i + 1])
        wr[i] = -50 if hh == ll else (hh - c[i]) / (hh - ll) * -100
    I["wr"] = wr
    I["mom"] = [None] * 10 + [c[i] - c[i - 10] for i in range(10, n)]
    mid = [(a + b) / 2 for a, b in zip(h, l)]
    s5, s34 = sma(mid, 5), sma(mid, 34)
    I["ao"] = [None if a is None or b is None else a - b for a, b in zip(s5, s34)]
    I["vol20"] = sma([float(x) for x in v], 20)
    return I


def vote_ma(px, ma):
    if ma is None:
        return None
    return 1 if px > ma else -1 if px < ma else 0


def tv_rating(i, c, I):
    """A rating in the style of TradingView's Technical Ratings: every moving
    average and oscillator votes buy (+1), sell (-1) or neutral (0)."""
    px = c[i]
    ma_votes = []
    for p in (10, 20, 30, 50, 100, 200):
        for kind in ("sma", "ema"):
            vv = vote_ma(px, I[f"{kind}{p}"][i])
            if vv is not None:
                ma_votes.append([f"{kind.upper()} {p}", round(I[f"{kind}{p}"][i], 2), vv])
    osc = []
    def add(name, val, vote):
        if val is not None:
            osc.append([name, round(val, 2), vote])
    r, rp = I["rsi"][i], I["rsi"][i - 1]
    if r is not None and rp is not None:
        add("RSI (14)", r, 1 if r < 30 and r > rp else -1 if r > 70 and r < rp else 0)
    k, d = I["stoch_k"][i], I["stoch_d"][i]
    if k is not None and d is not None:
        add("Stoch RSI (3,3,14,14)", k, 1 if k < 20 and k > d else -1 if k > 80 and k < d else 0)
    cc, cp = I["cci"][i], I["cci"][i - 1]
    if cc is not None and cp is not None:
        add("CCI (20)", cc, 1 if cc < -100 and cc > cp else -1 if cc > 100 and cc < cp else 0)
    a, ap, pd, md = I["adx"][i], I["adx"][i - 1], I["pdi"][i], I["mdi"][i]
    if None not in (a, ap, pd, md):
        add("ADX (14)", a, 1 if pd > md and a > 20 and a > ap else -1 if pd < md and a > 20 and a > ap else 0)
    ao, aop = I["ao"][i], I["ao"][i - 1]
    if ao is not None and aop is not None:
        add("Awesome Oscillator", ao, 1 if ao > 0 and ao > aop else -1 if ao < 0 and ao < aop else 0)
    m, mp = I["mom"][i], I["mom"][i - 1]
    if m is not None and mp is not None:
        add("Momentum (10)", m, 1 if m > mp else -1 if m < mp else 0)
    mc, ms = I["macd"][i], I["macd_sig"][i]
    if mc is not None and ms is not None:
        add("MACD (12,26)", mc, 1 if mc > ms else -1 if mc < ms else 0)
    w, wp = I["wr"][i], I["wr"][i - 1]
    if w is not None and wp is not None:
        add("Williams %R (14)", w, 1 if w < -80 and w > wp else -1 if w > -20 and w < wp else 0)
    def score(vs):
        return sum(x[2] for x in vs) / len(vs) if vs else 0
    sm, so = score(ma_votes), score(osc)
    return {"summary": round((sm + so) / 2, 3), "ma": round(sm, 3), "osc": round(so, 3), "ma_votes": ma_votes, "osc_votes": osc}


def rating_key(x):
    return "strong_buy" if x > 0.5 else "buy" if x > 0.1 else "strong_sell" if x < -0.5 else "sell" if x < -0.1 else "neutral"


def setups(i, c, I):
    """The trader-scanner daily rules, on closes."""
    out = []
    if i >= 20 and c[i] > max(c[i - 20:i]):
        out.append("breakout_20d")
    if i >= 15:
        rise = c[i - 5] / c[i - 15] - 1
        w = c[i - 4:i + 1]
        if rise > 0.10 and (max(w) - min(w)) / min(w) <= 0.05:
            out.append("bull_flag")
    s, sp = I["sma20"][i], I["sma20"][i - 1]
    if s and sp and c[i - 1] < sp and c[i] > s:
        out.append("reclaim_ma20")
    r, rp = I["rsi"][i], I["rsi"][i - 1]
    if r is not None and r < 30:
        out.append("oversold")
    if rp is not None and rp < 30 and c[i] > c[i - 1]:
        out.append("oversold_bounce")
    return out


def st_backtest(d, o, c, I):
    """Long only: buy next open after a Supertrend buy flip, sell next open after a sell flip."""
    trades, pos = [], None
    dirn = I["st_dir"]
    for i in range(1, len(c) - 1):
        if dirn[i] is None or dirn[i - 1] is None:
            continue
        if dirn[i] == 1 and dirn[i - 1] == -1 and pos is None:
            pos = (d[i + 1], o[i + 1])
        elif dirn[i] == -1 and dirn[i - 1] == 1 and pos is not None:
            trades.append({"in": pos[0], "buy": round(pos[1], 2), "out": d[i + 1], "sell": round(o[i + 1], 2),
                           "ret": round((o[i + 1] / pos[1] - 1) * 100, 2)})
            pos = None
    open_trade = None
    if pos:
        open_trade = {"in": pos[0], "buy": round(pos[1], 2), "ret": round((c[-1] / pos[1] - 1) * 100, 2)}
    comp = 1.0
    for t in trades:
        comp *= 1 + t["ret"] / 100
    fi = first_valid(dirn)
    bh = (c[-1] / c[fi] - 1) * 100 if fi < len(c) else None
    wins = sum(t["ret"] > 0 for t in trades)
    return {"trades": trades[-10:], "n": len(trades), "wins": wins,
            "avg": round(sum(t["ret"] for t in trades) / len(trades), 2) if trades else None,
            "total": round((comp - 1) * 100, 1), "buy_hold": round(bh, 1) if bh is not None else None,
            "since": d[fi] if fi < len(d) else None, "open": open_trade}


def exit_plan(i, h, l, c, I):
    a = I["atr"][i]
    stop_atr = c[i] - 2 * a
    low10 = min(l[i - 9:i + 1])
    stop = max(stop_atr, low10 * 0.995) if low10 < c[i] else stop_atr
    st = I["st"][i] if I["st_dir"][i] == 1 else None
    risk = c[i] - stop
    return {"entry": round(c[i], 2), "stop": round(stop, 2), "target": round(c[i] + 2 * risk, 2),
            "risk": round(risk, 2), "atr": round(a, 2), "supertrend": round(st, 2) if st else None,
            "trigger": round(max(h[i - 19:i + 1]), 2)}


def time_machine(o, h, l, c, plan, runs=10000, days=10, seed=19):
    """Bootstrap 10-session paths from the stock's own last 250 daily bars
    (each day's open/high/low/close relative to the prior close)."""
    k0 = max(1, len(c) - 250)
    days_pool = [(o[i] / c[i - 1], h[i] / c[i - 1], l[i] / c[i - 1], c[i] / c[i - 1]) for i in range(k0, len(c))]
    rnd = random.Random(seed)
    tgt = stp = 0
    ends = []
    for _ in range(runs):
        px, res = plan["entry"], None
        for _ in range(days):
            ro, rh, rl, rc = rnd.choice(days_pool)
            op, hi, lo = px * ro, px * rh, px * rl
            if op <= plan["stop"]:
                res = "stop"; break
            if op >= plan["target"]:
                res = "target"; break
            if lo <= plan["stop"]:  # stop checked first: conservative
                res = "stop"; break
            if hi >= plan["target"]:
                res = "target"; break
            px = px * rc
        if res == "target":
            tgt += 1
        elif res == "stop":
            stp += 1
        else:
            ends.append(px)
    ends.sort()
    return {"runs": runs, "days": days, "seed": seed, "target": round(tgt / runs * 100, 1), "stop": round(stp / runs * 100, 1),
            "neither": round((runs - tgt - stp) / runs * 100, 1),
            "median_end": round(ends[len(ends) // 2], 2) if ends else None,
            "ev_R": round((tgt * 2 - stp) / runs, 2)}


def build(sym, news, ptr):
    meta, bars = fetch_bars(sym)
    d = [b[0] for b in bars]
    o, h, l, c, v = ([b[k] for b in bars] for k in range(1, 6))
    n = len(c)
    I = indicators(o, h, l, c, v)
    i = n - 1
    base = {"symbol": sym, "name": meta.get("longName") or meta.get("shortName") or sym,
            "exchange": meta.get("fullExchangeName", ""), "history_days": n, "last_date": d[i],
            "close": round(c[i], 2), "change_pct": round((c[i] / c[i - 1] - 1) * 100, 2) if n > 1 else 0,
            "high_52w": round(max(h[-252:]), 2), "low_52w": round(min(l[-252:]), 2),
            "news": news.get(sym, [])[:8], "congress": ptr.get(sym, [])}
    cache_path = f"{WORK}/fund_cache.json"
    try:
        cache = json.load(open(cache_path))
    except Exception:
        cache = {}
    f = cache.get(sym)
    if not f or "error" in f:
        for attempt in range(4):
            f = fetch_fundamentals(sym)
            if "error" not in f:
                break
            time.sleep(4 * (attempt + 1))
        cache[sym] = f
        json.dump(cache, open(cache_path, "w"))
    base["fund"] = f
    keep = 260
    k0 = max(0, n - keep)
    def ser(x, nd=2):
        return [None if x[j] is None else round(x[j], nd) for j in range(k0, n)]
    base["bars"] = bars[k0:]
    if n < 60 or I["atr"][i] is None:
        base.update({"scored": False, "series": {"ema9": ser(I["ema9"]), "ema21": ser(I["ema21"])}, "markers": []})
        return base
    rt = tv_rating(i, c, I)
    st_dir = I["st_dir"][i]
    flips = []
    for j in range(max(1, k0), n):
        a, b = I["st_dir"][j - 1], I["st_dir"][j]
        if a is not None and b is not None and a != b:
            flips.append({"time": d[j], "side": "buy" if b == 1 else "sell", "price": round(c[j], 2)})
    crosses = []
    for j in range(max(1, k0), n):
        e9, e21, p9, p21 = I["ema9"][j], I["ema21"][j], I["ema9"][j - 1], I["ema21"][j - 1]
        if None in (e9, e21, p9, p21):
            continue
        if p9 <= p21 and e9 > e21:
            crosses.append({"time": d[j], "side": "buy", "price": round(c[j], 2)})
        elif p9 >= p21 and e9 < e21:
            crosses.append({"time": d[j], "side": "sell", "price": round(c[j], 2)})
    last_flip = None
    for j in range(n - 1, 0, -1):
        if I["st_dir"][j] != I["st_dir"][j - 1]:
            last_flip = {"date": d[j], "bars_ago": n - 1 - j, "price": round(c[j], 2)}
            break
    plan = exit_plan(i, h, l, c, I)
    tm = time_machine(o, h, l, c, plan)
    # rating history for the last 60 sessions (a small sparkline)
    rhist = [[d[j], tv_rating(j, c, I)["summary"]] for j in range(n - 60, n)]
    base.update({
        "scored": True, "short_history": n < 220,
        "rating": rt, "rating_key": rating_key(rt["summary"]), "rating_hist": rhist,
        "st_dir": st_dir, "st_last_flip": last_flip, "setups": setups(i, c, I),
        "ind": {"rsi": round(I["rsi"][i], 1), "macd": round(I["macd"][i], 3), "macd_sig": round(I["macd_sig"][i], 3),
                "adx": round(I["adx"][i], 1) if I["adx"][i] else None, "pdi": round(I["pdi"][i], 1), "mdi": round(I["mdi"][i], 1),
                "stoch_k": round(I["stoch_k"][i], 1) if I["stoch_k"][i] is not None else None,
                "bb_up": round(I["bb_up"][i], 2), "bb_lo": round(I["bb_lo"][i], 2),
                "sma50": round(I["sma50"][i], 2), "sma200": round(I["sma200"][i], 2) if I["sma200"][i] else None,
                "ema9": round(I["ema9"][i], 2), "ema21": round(I["ema21"][i], 2),
                "vol_ratio": round(v[i] / I["vol20"][i], 2) if I["vol20"][i] else None},
        "plan": plan, "tm": tm, "st_test": st_backtest(d, o, c, I),
        "markers": {"supertrend": flips, "ema": crosses},
        "series": {"ema9": ser(I["ema9"]), "ema21": ser(I["ema21"]), "sma50": ser(I["sma50"]), "sma200": ser(I["sma200"]),
                   "bb_up": ser(I["bb_up"]), "bb_lo": ser(I["bb_lo"]), "st": ser(I["st"]), "st_dir": [I["st_dir"][j] for j in range(k0, n)],
                   "rsi": ser(I["rsi"], 1), "macd": ser(I["macd"], 3), "macd_sig": ser(I["macd_sig"], 3), "macd_hist": ser(I["macd_hist"], 3)},
    })
    return base


def load_news(work):
    try:
        d = json.load(open(f"{work}/news.json"))
    except Exception:
        return {}, None
    by = {}
    for it in d.get("items", []):
        t = it.get("ticker")
        if not t:
            continue
        by.setdefault(t, []).append({"title": it.get("title"), "time": it.get("time") or it.get("published"),
                                     "link": it.get("link") or it.get("url"), "tags": it.get("tags", []),
                                     "source": it.get("publisher") or it.get("source")})
    for t in by:
        by[t].sort(key=lambda x: x["time"] or "", reverse=True)
    return by, d.get("checked")


def load_ptr(work):
    by = {}
    try:
        txt = open(f"{work}/ptr_rows.jsonl").read()
    except Exception:
        return by, 0
    dec, pos, docs = json.JSONDecoder(), 0, []
    while True:
        while pos < len(txt) and txt[pos] in " \r\n\t":
            pos += 1
        if pos >= len(txt):
            break
        try:
            obj, pos = dec.raw_decode(txt, pos)
            docs.append(obj)
        except Exception:
            nxt = txt.find("\n{", pos)
            if nxt < 0:
                break
            pos = nxt + 1
    for doc in docs:
        for r in doc.get("rows", []):
            t = r.get("ticker")
            if t in SYMBOLS:
                by.setdefault(t, []).append({"member": doc.get("name"), "filed": doc.get("filed"), "date": r.get("date"),
                                             "side": r.get("type_name"), "amount": r.get("amount"), "asset": r.get("asset"),
                                             "asset_type": r.get("asset_type"), "owner": r.get("owner_name")})
    return by, len(docs)


def main():
    news, news_checked = load_news(WORK)
    ptr, nptr = load_ptr(WORK)
    out, failed = [], []
    for s in SYMBOLS:
        try:
            x = build(s, news, ptr)
            out.append(x)
            if x["scored"]:
                print(f"ok {s:5} {x['last_date']} {x['close']:>8} rating {x['rating']['summary']:+.2f} {x['rating_key']:11} "
                      f"ST {'up' if x['st_dir']==1 else 'down'} setups {x['setups']} TM T{x['tm']['target']} S{x['tm']['stop']} "
                      f"STtest n{x['st_test']['n']} w{x['st_test']['wins']} tot {x['st_test']['total']} bh {x['st_test']['buy_hold']} "
                      f"earn {x['fund'].get('next_earnings')} news {len(x['news'])} cong {len(x['congress'])}")
            else:
                print(f"ok {s} (short history {x['history_days']}) earn {x['fund'].get('next_earnings')}")
        except Exception as e:
            import traceback; traceback.print_exc()
            failed.append(s)
        time.sleep(0.4)
    payload = {"generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
               "news_checked": news_checked, "congress_filings_read": nptr, "failed": failed, "stocks": out}
    json.dump(payload, open(OUT, "w"), separators=(",", ":"))
    print("wrote", OUT, len(out))


if __name__ == "__main__":
    OUT, WORK = sys.argv[1], sys.argv[2]
    main()
