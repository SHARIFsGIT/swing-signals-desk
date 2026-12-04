"""Build the beginner site's data: an index of every US stock, details for the
most traded ~410, closes for the rest, and today's top 3 to watch with an
honest history check. Usage: build_site3.py MKTDIR WORKDIR OUTDIR"""
import json, os, sys, math, random, datetime as dt, collections

MKT, WORK, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import indicators as B  # indicators, rating, setups, time machine, backtest
from zoneinfo import ZoneInfo

WATCH = ["NVDA", "TSLA", "ORCL", "CBRS", "ANT", "AAPL", "MSFT", "AMZN", "META", "GOOGL", "AMD"]
os.makedirs(f"{OUT}/a", exist_ok=True)
os.makedirs(f"{OUT}/b", exist_ok=True)


def r2(x, n=2):
    return None if x is None else round(x, n)


def chunk_key(sym):
    c = sym[0].upper()
    return c if c.isalpha() else "_"


scr = json.load(open(f"{MKT}/screener.json"))
Q = {x["symbol"]: x for x in scr["stocks"]}


def earn_date(q):
    ts = q.get("earningsTimestamp")
    if not ts:
        return None
    return dt.datetime.fromtimestamp(ts, dt.timezone(dt.timedelta(hours=-5))).strftime("%Y-%m-%d")


def analyst(q):
    a = q.get("averageAnalystRating")  # like "1.8 - Buy"
    if not a or " - " not in a:
        return None
    n, word = a.split(" - ", 1)
    try:
        return {"score": float(n), "word": word.strip().lower().replace(" ", "_")}
    except ValueError:
        return None


# ---------- tier A: full candles ----------
def load_bars(sym):
    try:
        res = json.load(open(f"{MKT}/bars/{sym}.json"))
    except Exception:
        return None
    q, meta = res["indicators"]["quote"][0], res["meta"]
    bars = []
    for i, t in enumerate(res.get("timestamp") or []):
        o, h, l, c, v = (q[k][i] for k in ("open", "high", "low", "close", "volume"))
        if None in (o, h, l, c):
            continue
        d = dt.datetime.fromtimestamp(t + meta.get("gmtoffset", 0), dt.timezone.utc).strftime("%Y-%m-%d")
        bars.append([d, o, h, l, c, int(v or 0)])
    return meta, bars


def day_score(i, c, v, I, spy_ret5):
    """The Top-3 score on bar i, with the reasons a beginner can read."""
    why, s = [], 0.0
    if I["st_dir"][i] == 1:
        s += 1; why.append(["w_trend", {}])
    if I["sma50"][i] and c[i] > I["sma50"][i]:
        s += 1
        if I["sma200"][i] and c[i] > I["sma200"][i]:
            why.append(["w_above_avg", {}])
    r5 = c[i] / c[i - 5] - 1 if i >= 5 else 0
    ex = (r5 - spy_ret5) * 100
    if ex > 2:
        s += 1; why.append(["w_beat", {"p": round(ex, 1)}])
    elif ex > 0:
        s += 0.5
    hi20 = max(c[i - 19:i + 1]) if i >= 19 else c[i]
    if c[i] >= 0.98 * hi20:
        s += 1; why.append(["w_high", {}])
    if I["vol20"][i] and v[i] > 1.3 * I["vol20"][i] and c[i] > c[i - 1]:
        s += 0.5; why.append(["w_volume", {"x": round(v[i] / I["vol20"][i], 1)}])
    r = I["rsi"][i]
    if r is not None:
        if 50 <= r <= 70:
            s += 0.5
        elif r > 75:
            s -= 1.5; why.append(["w_hot", {"r": round(r)}])
        elif r < 40:
            s -= 0.5
    s += max(-2, min(2, ex / 20))  # tie-breaker for relative strength
    return s, why


def simple_verdict(x):
    """Traffic light for tier A from the full checks."""
    stup = x["st_dir"] == 1
    rk = x["rating_key"]
    ed, dn = x.get("earnings"), x.get("earn_days")
    checks = [
        ["k_trend", stup, {}],
        ["k_rating", rk in ("buy", "strong_buy"), {"r": rk}],
        ["k_not_hot", x["rsi"] < 75, {"r": round(x["rsi"])}],
        ["k_no_earn", not (dn is not None and 0 <= dn <= 7), {"d": ed, "n": dn}],
        ["k_odds", x["tm"]["ev_R"] >= 0, {}],
        ["k_stop", x["plan"]["risk"] / x["plan"]["entry"] <= 0.12, {"p": round(x["plan"]["risk"] / x["plan"]["entry"] * 100, 1)}],
    ]
    fails = sum(1 for k in checks if not k[1])
    light = "r" if (not stup and rk in ("sell", "strong_sell")) else "g" if fails == 0 else "y"
    if not stup:
        hold = "sell"
    elif x["rsi"] > 75:
        hold = "trim"
    else:
        hold = "keep"
    return light, checks, hold


NY_NOW = dt.datetime.now(ZoneInfo("America/New_York"))
today = NY_NOW.date()
syms_a = [os.path.basename(p)[:-5] for p in os.listdir(f"{MKT}/bars")]
spy = load_bars("SPY")
spy_c = {b[0]: b[4] for b in spy[1]} if spy else {}
spy_dates = [b[0] for b in spy[1]] if spy else []

news_by, news_checked = B.load_news(WORK)
ptr_by = {}
try:
    txt = open(f"{WORK}/ptr_rows.jsonl").read()
    dec, pos = json.JSONDecoder(), 0
    while pos < len(txt):
        while pos < len(txt) and txt[pos] in " \r\n\t":
            pos += 1
        if pos >= len(txt):
            break
        try:
            doc, pos = dec.raw_decode(txt, pos)
        except Exception:
            nxt = txt.find("\n{", pos)
            if nxt < 0:
                break
            pos = nxt + 1
            continue
        for r in doc.get("rows", []):
            if r.get("ticker"):
                ptr_by.setdefault(r["ticker"], []).append({"member": (doc.get("name") or "").replace("Hon. ", ""), "date": r.get("date"),
                                                          "side": r.get("type_name"), "amount": r.get("amount"), "owner": r.get("owner_name")})
except Exception:
    pass

A, panel = {}, {}  # details; per-stock arrays for the backtest
for sym in syms_a:
    lb = load_bars(sym)
    if not lb or len(lb[1]) < 60:
        continue
    meta, bars = lb
    live = bars.pop() if bars and bars[-1][0] == today.isoformat() else None  # today's candle, still forming
    d = [b[0] for b in bars]
    o, h, l, c, v = ([b[k] for b in bars] for k in range(1, 6))
    n = len(c)
    I = B.indicators(o, h, l, c, v)
    i = n - 1
    if I["atr"][i] is None or I["st_dir"][i] is None:
        continue
    q = Q.get(sym, {})
    rt = B.tv_rating(i, c, I)
    now = q.get("regularMarketPrice") or (live[4] if live else c[i])
    plan = B.exit_plan(i, h, l, c, I)
    if live:  # re-anchor the plan on the live price, same stop rule
        low10 = min(l[i - 8:i + 1] + [live[3]])
        a = I["atr"][i]
        stop = max(now - 2 * a, low10 * 0.995) if low10 < now else now - 2 * a
        plan.update({"entry": round(now, 2), "stop": round(stop, 2), "risk": round(now - stop, 2), "target": round(now + 2 * (now - stop), 2)})
    tm = B.time_machine(o, h, l, c, plan, runs=4000)
    ed = earn_date(q)
    dn = (dt.date.fromisoformat(ed) - today).days if ed else None
    if dn is not None and dn < 0:
        ed, dn = None, None  # that was the last report, not the next one
    k0 = max(0, n - 130)
    flips = []
    for j in range(max(1, k0), n):
        a_, b_ = I["st_dir"][j - 1], I["st_dir"][j]
        if a_ is not None and b_ is not None and a_ != b_:
            flips.append([d[j], 1 if b_ == 1 else -1])
    last_flip = next(([d[j], n - 1 - j] for j in range(n - 1, 0, -1) if I["st_dir"][j] != I["st_dir"][j - 1]), None)
    spy5 = 0
    if d[i] in spy_c and i >= 5 and d[i - 5] in spy_c:
        spy5 = spy_c[d[i]] / spy_c[d[i - 5]] - 1
    sc, why = day_score(i, c, v, I, spy5)
    x = {
        "s": sym, "name": meta.get("longName") or q.get("longName") or q.get("shortName") or sym,
        "ex": meta.get("fullExchangeName", ""), "last": d[i], "close": r2(c[i]), "chg": r2((c[i] / c[i - 1] - 1) * 100),
        "pre": r2(q.get("preMarketChangePercent")) if q.get("marketState") in ("PRE", "PREPRE") else None,
        "pre_px": r2(q.get("preMarketPrice")) if q.get("marketState") in ("PRE", "PREPRE") else None,
        "hi52": r2(max(h[-252:])), "lo52": r2(min(l[-252:])), "earnings": ed, "earn_days": dn,
        "earn_est": bool(q.get("isEarningsDateEstimate")), "analyst": analyst(q),
        "mcap": q.get("marketCap"), "rsi": round(I["rsi"][i], 1), "atr_pct": round(I["atr"][i] / c[i] * 100, 2),
        "st_dir": I["st_dir"][i], "last_flip": last_flip, "rating": round(rt["summary"], 3), "rating_key": B.rating_key(rt["summary"]),
        "rating_ma": round(rt["ma"], 3), "rating_osc": round(rt["osc"], 3), "votes": rt["ma_votes"] + rt["osc_votes"],
        "setups": B.setups(i, c, I), "plan": plan, "tm": tm, "day_score": round(sc, 2), "why": why,
        "ema21": r2(I["ema21"][i]), "sma50": r2(I["sma50"][i]),
        "bars": [[b[0], r2(b[1]), r2(b[2]), r2(b[3]), r2(b[4]), b[5]] for b in bars[k0:] + ([live] if live else [])],
        "live": bool(live), "now": r2(now), "open_today": r2(live[1]) if live else None,
        "chg_today": r2((now / c[i] - 1) * 100) if live else None,
        "ser": {"st": [r2(I["st"][j]) for j in range(k0, n)], "sd": [I["st_dir"][j] for j in range(k0, n)],
                "ema9": [r2(I["ema9"][j]) for j in range(k0, n)], "ema21": [r2(I["ema21"][j]) for j in range(k0, n)],
                "sma50": [r2(I["sma50"][j]) for j in range(k0, n)], "sma200": [r2(I["sma200"][j]) for j in range(k0, n)],
                "rsi": [r2(I["rsi"][j], 1) for j in range(k0, n)]},
        "flips": flips, "st_test": {k: v_ for k, v_ in B.st_backtest(d, o, c, I).items() if k != "trades"},
        "news": news_by.get(sym, [])[:5], "congress": ptr_by.get(sym, [])[:6],
    }
    if x["chg"] is not None and x["chg"] > 8:
        x["why"].append(["w_jump", {"p": round(x["chg"], 1)}])
    x["light"], x["checks"], x["hold"] = simple_verdict(x)
    A[sym] = x
    panel[sym] = {"d": d, "o": o, "c": c, "v": v, "I": I, "hl": (h, l)}
print("tier A built", len(A))

# ---------- the honest history check of the Top-3 rule ----------
def qualifies(sym, i, P):
    c, v = P["c"], P["v"]
    if c[i] < 10 or i < 60:
        return False
    dv = sum(c[j] * v[j] for j in range(i - 19, i + 1)) / 20
    return dv >= 50e6


def score_on(sym, date_idx_map, day):
    P = panel[sym]
    i = date_idx_map[sym].get(day)
    if i is None or i < 210 or i + 1 >= len(P["c"]) or not qualifies(sym, i, P):
        return None
    spy5 = 0
    if day in spy_c:
        k = spy_dates.index(day)
        if k >= 5:
            spy5 = spy_c[day] / spy_c[spy_dates[k - 5]] - 1
    s, _ = B_score(sym, i, spy5)
    return (basic_ok(sym, i), s), i


def basic_ok(sym, i):
    P = panel[sym]
    I, c = P["I"], P["c"]
    if I["st_dir"][i] != 1 or I["rsi"][i] is None or I["rsi"][i] >= 75 or I["atr"][i] is None:
        return False
    if B.tv_rating(i, c, I)["summary"] <= 0.1:
        return False
    hl = P.get("hl")
    pl = B.exit_plan(i, hl[0], hl[1], c, I)
    return pl["risk"] / pl["entry"] <= 0.12


def B_score(sym, i, spy5):
    P = panel[sym]
    return day_score(i, P["c"], P["v"], P["I"], spy5)


idx = {s: {d: k for k, d in enumerate(P["d"])} for s, P in panel.items()}
test_days = [d for d in spy_dates[-121:-1]]
hist = []
for day in test_days:
    cand = []
    for s in panel:
        if s in ("SPY", "QQQ"):
            continue
        r = score_on(s, idx, day)
        if r:
            cand.append((r[0], s, r[1]))
    if len(cand) < 20:
        continue
    cand.sort(reverse=True)
    def nxt(s, i):
        P = panel[s]
        return (P["c"][i + 1] / P["o"][i + 1] - 1) * 100, (P["c"][i + 1] / P["c"][i] - 1) * 100
    allr = [nxt(s, i) for _, s, i in cand]
    top = [nxt(s, i) for _, s, i in cand[:3]]
    hist.append({"day": day, "picks": [s for _, s, _ in cand[:3]], "top_oc": sum(t[0] for t in top) / 3, "top_cc": sum(t[1] for t in top) / 3,
                 "all_oc": sum(t[0] for t in allr) / len(allr), "all_cc": sum(t[1] for t in allr) / len(allr),
                 "top_up": sum(t[1] > 0 for t in top), "all_up": sum(t[1] > 0 for t in allr) / len(allr) * 3})
N = len(hist)
bt = {"days": N, "from": hist[0]["day"] if hist else None, "to": hist[-1]["day"] if hist else None,
      "pick_up_pct": round(sum(h["top_up"] for h in hist) / (3 * N) * 100, 1) if N else None,
      "all_up_pct": round(sum(h["all_up"] for h in hist) / (3 * N) * 100, 1) if N else None,
      "pick_avg_cc": round(sum(h["top_cc"] for h in hist) / N, 3) if N else None,
      "all_avg_cc": round(sum(h["all_cc"] for h in hist) / N, 3) if N else None,
      "pick_avg_oc": round(sum(h["top_oc"] for h in hist) / N, 3) if N else None,
      "all_avg_oc": round(sum(h["all_oc"] for h in hist) / N, 3) if N else None,
      "beat_days_pct": round(sum(h["top_cc"] > h["all_cc"] for h in hist) / N * 100, 1) if N else None,
      "recent": [{"day": h["day"], "picks": h["picks"], "ret": round(h["top_cc"], 2), "all": round(h["all_cc"], 2)} for h in hist[-10:]]}
print("backtest", json.dumps({k: v for k, v in bt.items() if k != "recent"}))

# ---------- today's top 3 ----------
cands = []
for s, x in A.items():
    if s in ("SPY", "QQQ"):
        continue
    P = panel[s]
    i = len(P["c"]) - 1
    if not qualifies(s, i, P):
        continue
    if x["earn_days"] is not None and 0 <= x["earn_days"] <= 2:
        continue  # a report tonight or tomorrow can gap either way
    cands.append(((basic_ok(s, i), x["day_score"] + (0.3 if (x["pre"] or 0) > 0.5 else -0.3 if (x["pre"] or 0) < -1 else 0)), s))
cands.sort(reverse=True)
top3 = [s for _, s in cands[:3]]
picked_at = None
mpath = f"{MKT}/top3_morning.json"
try:
    mo = json.load(open(mpath))
    if mo.get("date") == today.isoformat() and all(s in A for s in mo["top3"]):
        top3, picked_at = mo["top3"], mo["at"]
except Exception:
    mo = None
if picked_at is None and (NY_NOW.hour, NY_NOW.minute) < (9, 30):
    picked_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    json.dump({"date": today.isoformat(), "top3": top3, "at": picked_at}, open(mpath, "w"))
score = []
for s in top3:
    x = A[s]
    score.append({"s": s, "prev": x["close"], "open": x["open_today"], "now": x["now"], "chg": x["chg_today"],
                  "from_open": r2((x["now"] / x["open_today"] - 1) * 100) if x["open_today"] else None,
                  "hit_stop": x["now"] <= x["plan"]["stop"]})
print("top3", [(s, A[s]["day_score"], A[s]["pre"], A[s]["light"]) for s in top3])
print("next 7", [(s, sc[0], round(sc[1], 2)) for sc, s in cands[3:10]])

# market mood
def mood(sym):
    x = A.get(sym)
    if not x:
        return None
    return {"s": sym, "close": x["now"], "chg": x["chg_today"] if x["live"] else x["chg"], "st_dir": x["st_dir"], "rating_key": x["rating_key"], "pre": x["pre"]}

liq = [q for q in Q.values() if (q.get("regularMarketPrice") or 0) >= 5 and (q.get("averageDailyVolume3Month") or 0) * q["regularMarketPrice"] >= 20e6
       and q.get("regularMarketChangePercent") is not None]
def mv(q):
    return [q["symbol"], (q.get("longName") or q.get("shortName") or "")[:40], r2(q["regularMarketPrice"]), r2(q["regularMarketChangePercent"])]
liq.sort(key=lambda q: -q["regularMarketChangePercent"])
movers = {"up": [mv(q) for q in liq[:6]], "down": [mv(q) for q in liq[-6:][::-1]]}
upn = sum(q["regularMarketChangePercent"] > 0 for q in liq)
dnn = sum(q["regularMarketChangePercent"] < 0 for q in liq)
ab50 = [q for q in liq if q.get("fiftyDayAverage")]
breadth = {"n": len(liq), "up": round(upn / len(liq) * 100, 1), "down": round(dnn / len(liq) * 100, 1),
           "above50": round(sum(q["regularMarketPrice"] > q["fiftyDayAverage"] for q in ab50) / len(ab50) * 100, 1)}
big = sorted([q for q in Q.values() if q.get("marketCap") and q.get("regularMarketChangePercent") is not None], key=lambda q: -q["marketCap"])[:60]
heat = [[q["symbol"], q["marketCap"], r2(q["regularMarketChangePercent"]), r2(q["regularMarketPrice"])] for q in big]
mstate = collections.Counter(q.get("marketState") for q in Q.values()).most_common(1)[0][0]
print("movers", movers["up"][:2], "breadth", breadth, "state", mstate)

top = {"generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), "data_to": A["SPY"]["last"] if "SPY" in A else None,
       "screener_at": scr.get("fetched"), "market_state": mstate, "today": today.isoformat(), "picked_at": picked_at, "scorecard": score,
       "movers": movers, "breadth": breadth, "heat": heat, "top3": top3, "backtest": bt, "mood": [mood("SPY"), mood("QQQ")],
       "top3_detail": {s: {k: A[s][k] for k in ("s", "name", "close", "chg", "pre", "pre_px", "why", "plan", "light", "rating_key", "earnings", "earn_days", "atr_pct", "tm", "rsi", "last", "now", "chg_today", "live")} for s in top3},
       "watch": WATCH, "universe": len(Q), "detailed": len(A), "candidates": len(cands), "news_checked": news_checked}
intra = {}
for f in (os.listdir(f"{MKT}/intraday") if os.path.isdir(f"{MKT}/intraday") else []):
    try:
        res = json.load(open(f"{MKT}/intraday/{f}"))
        q_ = res["indicators"]["quote"][0]
        rows_ = [[t, r2(q_["open"][k]), r2(q_["high"][k]), r2(q_["low"][k]), r2(q_["close"][k])] for k, t in enumerate(res.get("timestamp") or [])
                 if None not in (q_["open"][k], q_["high"][k], q_["low"][k], q_["close"][k])]
        if rows_ and dt.datetime.fromtimestamp(rows_[-1][0], ZoneInfo("America/New_York")).date() == today:
            intra[f[:-5]] = rows_
    except Exception:
        pass
top["intraday"] = intra
json.dump(top, open(f"{OUT}/top.json", "w"), separators=(",", ":"))

# ---------- write details by first letter ----------
by = collections.defaultdict(dict)
for s, x in A.items():
    by[chunk_key(s)][s] = x
for k, m in by.items():
    json.dump(m, open(f"{OUT}/a/{k}.json", "w"), separators=(",", ":"))

# ---------- tier B closes ----------
try:
    sp = json.load(open(f"{MKT}/spark.json"))
except Exception:
    sp = {}
byb = collections.defaultdict(dict)
for s, arr in sp.items():
    if s in A or len(arr) < 2:
        continue
    byb[chunk_key(s)][s] = {"t0": dt.datetime.fromtimestamp(arr[0][0], dt.timezone.utc).strftime("%Y-%m-%d"),
                            "d": [dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime("%m%d") for t, _ in arr],
                            "c": [round(cv, 2) for _, cv in arr]}
for k, m in byb.items():
    json.dump(m, open(f"{OUT}/b/{k}.json", "w"), separators=(",", ":"))

# ---------- index of every stock ----------
def light_b(q):
    p, f, t = q.get("regularMarketPrice"), q.get("fiftyDayAverage"), q.get("twoHundredDayAverage")
    if not (p and f and t):
        return "n"
    if p > f > t:
        return "g"
    if p < f < t:
        return "r"
    return "y"

TVX = {"NMS": "NASDAQ", "NGM": "NASDAQ", "NCM": "NASDAQ", "NAS": "NASDAQ", "NYQ": "NYSE", "ASE": "AMEX", "PCX": "AMEX", "BTS": "CBOE"}
rows = []
for s, q in Q.items():
    if s in A:
        x = A[s]
        lb_ = x["bars"][-1] if x["live"] else None
        rows.append([s, (x["name"] or "")[:48], x["now"], x["chg_today"] if x["live"] else x["chg"], x["light"], 1, q.get("marketCap") or 0, chunk_key(s), TVX.get(q.get("exchange"), ""),
                     lb_[1] if lb_ else None, lb_[2] if lb_ else None, lb_[3] if lb_ else None])
    else:
        rows.append([s, (q.get("longName") or q.get("shortName") or s)[:48], r2(q.get("regularMarketPrice")), r2(q.get("regularMarketChangePercent")),
                     light_b(q), 0, q.get("marketCap") or 0, chunk_key(s), TVX.get(q.get("exchange"), "")])
# info for tier B detail cards, kept in the index file to avoid a second lookup
def next_earn(q):
    e = earn_date(q)
    return e if e and e >= today.isoformat() else None
extra = {s: [r2(q.get("fiftyDayAverage")), r2(q.get("twoHundredDayAverage")), r2(q.get("fiftyTwoWeekLow")), r2(q.get("fiftyTwoWeekHigh")),
             next_earn(q), (analyst(q) or {}).get("word"), q.get("fullExchangeName")] for s, q in Q.items() if s not in A}
rows.sort(key=lambda r: -(r[6] or 0))
json.dump({"cols": ["s", "name", "price", "chg", "light", "detailed", "mcap", "chunk", "tvx", "open", "high", "low"], "rows": rows, "extra": extra},
          open(f"{OUT}/index.json", "w"), separators=(",", ":"))
print("index", len(rows), "tier B with closes", sum(len(m) for m in byb.values()))
