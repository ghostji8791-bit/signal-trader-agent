# -*- coding: utf-8 -*-
"""Bade time frame ka trend tareeka (paper trade). BTC ke 2018-2026 data par fees kaat kar jo bacha, wahi yahan hai.
 swing: 4H candle pichhli 55 candle ke high/low ke bahar band ho to entry. SL 3 ATR, phir price ke peeche chalta hai. Ulta breakout aaye to palat jao.
 box1 : aapka 1H BUY/SELL box, sirf 1D trend (EMA 50) ki taraf. Target nahi, SL 3 ATR peeche chalta hai. Aadha size.
Target fix nahi: bade trend hi saare chhote loss bharte hain. Zyada trade haarte hain (100 me kareeb 38 jeet)."""
import market, indicator
B = None                       # brain (main se jodta hai)
N, M = 55, 3.0
COINS = ("BTC", "ETH", "SOL", "XRP", "BNB", "DOGE", "ADA", "LTC", "LINK", "BCH", "XAU")
NAME = {"swing": "4H trend breakout", "box1": "1H box + trailing SL"}
TF_ = {"swing": "240", "box1": "60"}
SEEN, PLAN = {}, {}            # (pair, kind) -> {done, try, look}; pair -> {hi, lo, t}

def ok_pair(p): return market.sym(p).startswith(COINS)

def atrs(k, n):
    out, e = [], k[0][2] - k[0][3]
    for i, x in enumerate(k):
        tr = x[2] - x[3] if i == 0 else max(x[2] - x[3], abs(x[2] - k[i - 1][4]), abs(x[3] - k[i - 1][4]))
        e += (tr - e) / n; out.append(e)
    return out

def band(k):
    """Agli candle ke liye breakout ke level."""
    return max(x[2] for x in k[-N:]), min(x[3] for x in k[-N:])

def breakout(k):
    if len(k) < N + 30: return 0
    hi, lo = band(k[:-1]); c = k[-1][4]
    return 1 if c > hi else -1 if c < lo else 0

def day_trend(d, c):
    """d: band 1D candles. +1 = price 1D EMA 50 ke upar."""
    if len(d) < 60: return 0
    e = indicator.ema([x[4] for x in d], 50)[-1]
    return 1 if d[-1][4] > e else -1

def step(tr, b, atr, ev, closed=True):
    """Ek candle aage. closed=False: chalti candle, sirf entry aur SL dekho."""
    t, o, h, l, c = b[:5]; buy = tr["side"] == "BUY"; s = 1 if buy else -1
    if tr["status"] == "PENDING":
        if (h >= tr["entry"] if buy else l <= tr["entry"]):
            e = max(tr["entry"], o) if buy else min(tr["entry"], o)
            tr.update(status="OPEN", opened=t, entry=e, risk=abs(e - tr["sl0"]), best=e)
            if tr["taken"]: ev.append(f"📒 PAPER: {tr['pair']} {tr['side']} entry ho gayi @ {e:.6g} ({NAME[tr['kind']]})")
        elif closed:
            tr["barsSeen"] += 1
            if tr["barsSeen"] >= tr["within"]: tr.update(status="NOENTRY", closed=t, closedAt=B.now(), noWhy=f"{tr['within']} candle me entry nahi aayi")
    if tr["status"] == "OPEN":
        r = tr["risk"]
        tr["mfe"] = round(max(tr["mfe"], s * ((h if buy else l) - tr["entry"]) / r), 2); tr["mae"] = round(max(tr["mae"], s * (tr["entry"] - (l if buy else h)) / r), 2)
        if (l <= tr["sl"] if buy else h >= tr["sl"]):
            px = tr["sl"] if tr["opened"] == t else min(tr["sl"], o) if buy else max(tr["sl"], o)
            end(tr, t, px, "TRAIL" if s * (tr["sl"] - tr["sl0"]) > 0 else "SL", ev)
        elif closed:
            tr["best"] = max(tr["best"], c) if buy else min(tr["best"], c)
            ns = tr["best"] - s * M * atr
            if s * (ns - tr["sl"]) > 0: tr["sl"] = ns; tr["be"] = s * (ns - tr["entry"]) >= 0
    if closed: tr["lastT"] = t

def end(tr, t, px, why, ev):
    if tr["side"] == "BUY": tr["fund"] = .0001 * max(0, t - tr["opened"]) / 28800 * tr["entry"] / tr["risk"]      # funding: BUY ko kareeb 0.01% har 8 ghante
    B.close_trade(tr, t, px, why, ev); tr["track"] = 0; tr.pop("post", None)

def new(pair, kind, d, t, entry, sl, why, size, market_now, ev, tf_sec):
    S, c = B.S, B.S["cfg"]; side = "BUY" if d > 0 else "SELL"; no = []
    same = [x for x in S["trades"] if x["src"] == "swing" and x["taken"] and x["status"] in ("PENDING", "OPEN") and x["side"] == side and market.sym(x["pair"]).startswith(COINS[:-1])]
    if not c["auto"]: no.append("khud paper trade band hai (aapne band kiya)")
    if market.sym(pair).startswith(COINS[:-1]) and len({x["pair"] for x in same} - {pair}) >= c["maxSame"]: no.append(f"pehle se {len(same)} crypto {side} chal rahe, sab saath girte hain")
    if B.rule_of("pair:" + pair) == "skip" and S["userRules"].get("pair:" + pair): no.append("ye pair aapne band kiya hai")
    cr = B.cost_R(pair, entry, sl, abs(entry - sl))
    if cr > c["maxCostR"]: no.append(f"fees risk ka {cr * 100:.0f}%")
    tr = B.make_trade({"pair": pair, "side": side, "t": t, "entry": entry, "sl": sl, "tp": None, "rr": 0, "within": 3, "res": tf_sec, "maxSec": 10 ** 9, "tf": TF_[kind], "kind": kind, "key": f"{pair}|{side}|{t}|{kind}"}, not no, size, [], why if not no else "; ".join(no), "swing")
    tr.update(useBe=False, best=entry)
    if market_now: tr.update(status="OPEN", opened=t + tf_sec, lastT=t)
    S["trades"].append(tr); nm = f"{pair} {side} ({NAME[kind]})"
    B.think("signal", nm, ("LO: " if not no else "MAT LO: ") + tr["why"], "no" if no else "yes", pair, [
        {"k": "Tareeka", "v": why, "ok": "yes"}, {"k": "SL", "v": f"{sl:.6g}, trend chala to SL peeche chalega", "ok": "yes"},
        {"k": "Fees vs SL", "v": f"kharcha risk ka {cr * 100:.0f}%", "ok": "yes" if cr <= c["maxCostR"] else "no"}] + [{"k": "Rok", "v": x, "ok": "no"} for x in no])
    if not no: ev.append(f"📈 {NAME[kind].upper()}: {pair} {side}\n{why}\n📒 Paper: {'entry' if market_now else 'entry tab jab price aaye'} {entry:.6g} · SL {sl:.6g} · risk ${tr['riskAmt']}\nTarget fix nahi, SL peeche chalega.")
    return tr

def run(pair, kind, k, cur, day=None, late=0, px=None):
    """k: band candles; cur: chalti candle ka samay. Khule trade aage badhao, phir naya signal dekho."""
    S, ev = B.S, []; n = 20 if kind == "swing" else 14; sec = market.TF[TF_[kind]][1]
    with B.LOCK:
        a = atrs(k, n); mine = [t for t in S["trades"] if t["src"] == "swing" and t["pair"] == pair and t.get("kind") == kind and t["status"] in ("PENDING", "OPEN")]
        for tr in mine:
            for i, b in enumerate(k):
                if b[0] > tr["lastT"] and tr["status"] in ("PENDING", "OPEN"): step(tr, b, a[i], ev)
        live_ = [t for t in mine if t["status"] in ("PENDING", "OPEN")]; last = k[-1]
        if kind == "swing":
            PLAN[pair] = dict(zip(("hi", "lo"), band(k)), t=B.now())
            d = breakout(k)
            if d and B.S["cfg"]["swing"]:
                px = px or last[4]
                for tr in list(live_):
                    if (tr["side"] == "BUY") != (d > 0): end(tr, cur, px, "PALTA", ev); live_.remove(tr)
                if not live_ and late < 7200:
                    new(pair, kind, d, last[0], px, px - d * M * a[-1], f"4H candle pichhli {N} candle ke {'high ke upar' if d > 0 else 'low ke neeche'} band hui", 1, True, ev, sec)
        elif not live_ and B.S["cfg"]["box1"] and day:
            r = indicator.read(k); g = next((x for x in r["box"] if x["i"] == len(k) - 1), None)
            if g and day_trend(day, last[4]) == g["d"]:
                d = g["d"]; w = k[-5:]; at = a[-1]
                e = last[2] + .02 * at if d > 0 else last[3] - .02 * at
                sl = min(x[3] for x in w) - .1 * at if d > 0 else max(x[2] for x in w) + .1 * at
                new(pair, kind, d, last[0], e, sl, f"1H {'BUY' if d > 0 else 'SELL'} box, aur 1D trend bhi usi taraf", .5, False, ev, sec)
        B.save()
    for e in ev: B.tg(e)

def scan():
    c = B.S["cfg"]
    for kind in ("swing", "box1"):
        tf = TF_[kind]; sec = market.TF[tf][1]; cur = int(B.now()) // sec * sec; late = B.now() - cur
        if late < 5: continue
        for p in B.pairs():
            if not ok_pair(p): continue
            act = [t for t in B.S["trades"] if t["src"] == "swing" and t["pair"] == p and t.get("kind") == kind and t["status"] in ("PENDING", "OPEN")]
            if not c[kind] and not act: continue
            d = SEEN.setdefault((p, kind), {"done": 0, "try": 0, "look": 0})
            due = d["done"] != cur; peek = act and B.now() - d["look"] > 60
            if not (due or peek) or B.now() < d["try"]: continue
            d["try"] = B.now() + 20
            k, src = market.klines(p, tf, 500, ttl=3)
            if len(k) < N + 40 or not src or "purana" in src or src == "TradingView":
                if late > 600: d["done"] = cur
                return
            done = [x[:5] for x in k if x[0] < cur]; now_ = [x[:5] for x in k if x[0] == cur]
            if due:
                if done[-1][0] != cur - sec:
                    if late > 300: d["done"] = cur
                    return
                day = [x[:5] for x in market.klines(p, "D", 200, ttl=1800)[0] if x[0] + 86400 <= cur] if kind == "box1" else None
                d["done"] = cur; run(p, kind, done, cur, day, late, now_[-1][4] if now_ else None)
            if now_ and act:
                ev = []; d["look"] = B.now()
                with B.LOCK:
                    for tr in B.S["trades"]:
                        if tr["src"] == "swing" and tr["pair"] == p and tr.get("kind") == kind and tr["status"] in ("PENDING", "OPEN"): step(tr, now_[-1], 0, ev, False)
                    if ev: B.save()
                for e in ev: B.tg(e)
            return

def public():
    """App ke liye: agla level aur ab tak ka asli paper record."""
    out = {}
    for kd in NAME:
        x = [t for t in B.S["trades"] if t["src"] == "swing" and t.get("kind") == kd and t["taken"] and t["status"] == "CLOSED"]
        out[kd] = {"n": len(x), "w": sum(1 for t in x if t["R"] > 0), "R": round(sum(t["R"] for t in x), 2), "open": sum(1 for t in B.S["trades"] if t["src"] == "swing" and t.get("kind") == kd and t["taken"] and t["status"] == "OPEN")}
    return out
