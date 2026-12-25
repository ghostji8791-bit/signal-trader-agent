# -*- coding: utf-8 -*-
"""Bade time frame ka tareeka (paper trade), BTC ke 2018-2026 data par fees kaat kar jaancha hua.
Entry: 4H breakout (55 candle) ya aapka 1H BUY/SELL box, aur bharose ka score 5 me se 4+. Kam score: sirf record.
day5 : 5m par "din ka breakout". Din ke open (5:30 subah IST) se kal ki range ka aadha door 5m close, 1D trend ki taraf. SL aadhi range,
exit din khatam par. 5 sharten poori hon tabhi.
4H / 1H ka exit candle padh kar: 1R ke baad mazboot ulti candle aaye to cost to cost; trend saaf ho to SL door, bazaar uljha ho to paas;
chahe to uljhe bazaar me aadha munafa 1:2 par (setting). Zyada trade haarte hain (100 me kareeb 36 jeet), bade trend loss bharte hain."""
import market, indicator
B = None                       # brain (main se jodta hai)
N, M = 55, 3.0
COINS = ("BTC", "ETH", "SOL", "XRP", "BNB", "DOGE", "ADA", "LTC", "LINK", "BCH", "XAU")
NAME = {"day5": "5m din ka breakout", "swing": "4H trend breakout", "box1": "1H box, bharose wala"}
TF_ = {"day5": "5", "swing": "240", "box1": "60"}
SEEN, PLAN, PLAN5 = {}, {}, {}            # (pair, kind) -> {done, try, look}; pair -> {hi, lo, t}

def real_days(p, day):
    """Gold me Sat / Sunday ki candle asli bazaar ki nahi: hata do."""
    return [x for x in day if (x[0] // 86400 + 3) % 7 < 5] if market.sym(p).startswith("XAU") else day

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

def day_pull(d):
    """1D trend kitna mazboot: (close - EMA 50) / 1D ATR. + upar, - neeche. d: band 1D candles."""
    if len(d) < 60: return None
    return (d[-1][4] - indicator.ema([x[4] for x in d], 50)[-1]) / atrs(d, 14)[-1]

def clean(k, n=20):
    """Chaal kitni seedhi: 1 = ek hi taraf, 0 = uljhi hui."""
    c = [x[4] for x in k[-n - 1:]]; s = sum(abs(q - p) for p, q in zip(c, c[1:]))
    return abs(c[-1] - c[0]) / s if s and len(c) > n else 0

def score(k, a, d, pull):
    """Bharosa 5 me se. Har shart 2018-22 par chuni, 2023-24 aur 2025-26 par alag se jaanchi."""
    x, at = k[-1], a[-1]; c = [q[4] for q in k]; pull = (pull or 0) * d
    sz = (x[2] - x[3]) / at; sep = (indicator.ema(c, 9)[-1] - indicator.ema(c, 21)[-1]) * d / at; vol = at / (sum(a[-100:]) / len(a[-100:]))
    return [("1D trend isi taraf", pull > 0, "haan" if pull > 0 else "nahi, ulta hai"), ("1D trend mazboot", pull > 1.3, f"{pull:.1f} ATR (1.3+ chahiye)"),
            ("Signal candle me dum", sz >= 1.1, f"aam candle ka {sz:.1f} guna (1.1+ chahiye)"), ("9 aur 21 EMA khule", sep >= .27, f"{sep:.2f} ATR (0.27+ chahiye)"),
            ("Bazaar me jaan", vol >= .85, f"chaal aam se {vol * 100:.0f}% (85%+ chahiye)")]

def levels5(k, day):
    """Aaj ke 5m level: din ka open + / - kal ki range ka aadha."""
    d0 = k[-1][0] // 86400 * 86400; op = next((x[1] for x in k if x[0] == d0), None); y = [x for x in day if x[0] < d0]
    mon = (d0 // 86400 + 3) % 7 == 0 and len(y) and y[-1][0] == d0 - 3 * 86400          # gold: Monday ka "kal" Friday hai
    if op is None or len(y) < 60 or not (y[-1][0] == d0 - 86400 or mon): return None
    r = y[-1][2] - y[-1][3]
    return {"hi": op + .5 * r, "lo": op - .5 * r, "half": .5 * r, "comp": r / atrs(y, 14)[-1], "pull": day_pull(y), "d0": d0}

def signal5(k, a, L):
    """Is 5m candle ne level toda? Wapas: taraf, sharten."""
    x, p = k[-1], k[-2]
    if not L or x[0] == L["d0"] or p[0] < L["d0"]: return 0, []
    d = 1 if x[4] > L["hi"] and not p[4] > L["hi"] else -1 if x[4] < L["lo"] and not p[4] < L["lo"] else 0
    if not d: return 0, []
    sod, wd, sz = x[0] % 86400, (x[0] // 86400 + 3) % 7, (x[2] - x[3]) / a[-1]
    return d, [("1D trend isi taraf", (1 if L["pull"] > 0 else -1) == d, "haan" if (1 if L["pull"] > 0 else -1) == d else "nahi, ulta hai"), ("Sat / Sunday nahi", wd < 5, "haan" if wd < 5 else "aaj weekend hai, chaal kamzor"),
               ("Subah 5:30 se raat 9:30 ke beech", sod < 57600, "haan" if sod < 57600 else "din ka aakhri hissa, chaal kamzor"), ("Kal ka din aam tha", .25 <= L["comp"] <= 1.2, f"kal ki range aam din ka {L['comp']:.1f} guna (0.25 se 1.2 tak theek)"),
               ("Signal candle me dum", sz >= 1.1, f"aam candle ka {sz:.1f} guna (1.1+ chahiye)")]

def step(tr, b, atr, ev, closed=True, er=0, er0=0):
    """Ek candle aage. closed=False: chalti candle, sirf entry aur SL dekho. er / er0: is aur pichhli candle tak chaal kitni seedhi."""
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
        r = tr["risk"]; tp = tr["entry"] + s * 2 * r
        if (l <= tr["sl"] if buy else h >= tr["sl"]):
            px = tr["sl"] if tr["opened"] == t else min(tr["sl"], o) if buy else max(tr["sl"], o)
            end(tr, t, px, "SL" if s * (tr["sl"] - tr["sl0"]) <= 0 else "BE" if tr["sl"] == tr["entry"] else "TRAIL", ev)
        else:
            tr["mfe"] = round(max(tr["mfe"], s * ((h if buy else l) - tr["entry"]) / r), 2); tr["mae"] = round(max(tr["mae"], s * (tr["entry"] - (l if buy else h)) / r), 2)
            if tr["kind"] == "day5":
                if closed and t % 86400 >= 86100: end(tr, t, c, "DIN", ev)
                if closed: tr["lastT"] = t
                return
            if B.S["cfg"]["half12"] and not tr.get("half") and er0 < .2 and (h >= tp if buy else l <= tp):
                tr["half"] = 2.0
                if tr["taken"]: ev.append(f"📒 PAPER: {tr['pair']} {tr['side']} 1:2 pahuncha, bazaar uljha hai isliye aadha munafa le liya")
            if closed:
                tr["best"] = max(tr["best"], c) if buy else min(tr["best"], c)
                if tr["mfe"] >= 1 and (o - c) * s >= .6 * atr and (c - tr["entry"]) * s > 0 and (tr["entry"] - tr["sl"]) * s > 0:
                    tr["sl"] = tr["entry"]; tr["be"] = True
                    if tr["taken"]: ev.append(f"📒 PAPER: {tr['pair']} {tr['side']} me mazboot ulti candle aayi, SL cost to cost kiya")
                m = M if tr["kind"] == "box1" else 4.0 if er >= .35 else 2.5
                ns = tr["best"] - s * m * atr
                if s * (ns - tr["sl"]) > 0: tr["sl"] = ns; tr["be"] = s * (ns - tr["entry"]) >= 0
    if closed: tr["lastT"] = t

def end(tr, t, px, why, ev):
    if tr["side"] == "BUY": tr["fund"] = .0001 * max(0, t - tr["opened"]) / 28800 * tr["entry"] / tr["risk"]      # funding: BUY ko kareeb 0.01% har 8 ghante
    B.close_trade(tr, t, px, why, ev); tr["track"] = 0; tr.pop("post", None)

def new(pair, kind, d, t, entry, sl, why, size, market_now, ev, tf_sec, checks=()):
    S, c = B.S, B.S["cfg"]; side = "BUY" if d > 0 else "SELL"; no = []; pts = sum(1 for q in checks if q[1])
    if checks and pts < (len(checks) if kind == "day5" else c["minScore"]): no.append(f"bharosa sirf {pts}/5: " + ", ".join(q[0] + " nahi" for q in checks if not q[1]))
    same = [x for x in S["trades"] if x["src"] == "swing" and x.get("kind") == kind and x["taken"] and x["status"] in ("PENDING", "OPEN") and x["side"] == side and market.sym(x["pair"]).startswith(COINS[:-1])]
    if not c["auto"]: no.append("khud paper trade band hai (aapne band kiya)")
    if market.sym(pair).startswith(COINS[:-1]) and len({x["pair"] for x in same} - {pair}) >= c["maxSame"]: no.append(f"pehle se {len(same)} crypto {side} chal rahe, sab saath girte hain")
    if B.rule_of("pair:" + pair) == "skip" and S["userRules"].get("pair:" + pair): no.append("ye pair aapne band kiya hai")
    cr = B.cost_R(pair, entry, sl, abs(entry - sl))
    if c["fees"] and cr > c["maxCostR"]: no.append(f"fees risk ka {cr * 100:.0f}%")
    tr = B.make_trade({"pair": pair, "side": side, "t": t, "entry": entry, "sl": sl, "tp": None, "rr": 0, "within": 3, "res": tf_sec, "maxSec": 10 ** 9, "tf": TF_[kind], "kind": kind, "key": f"{pair}|{side}|{t}|{kind}"}, not no, size, [], why if not no else "; ".join(no), "swing")
    tr.update(useBe=False, best=entry)
    if market_now: tr.update(status="OPEN", opened=t + tf_sec, lastT=t)
    tr["pts"] = pts; S["trades"].append(tr); nm = f"{pair} {side} ({NAME[kind]})"
    B.think("signal", nm, ("LO: " if not no else "MAT LO: ") + tr["why"], "no" if no else "yes", pair, [
        {"k": "Tareeka", "v": why, "ok": "yes"}] + [{"k": q[0], "v": q[2], "ok": "yes" if q[1] else "no"} for q in checks] + [{"k": "SL", "v": f"{sl:.6g}" + (", warna din khatam par exit" if kind == "day5" else ", aage candle dekh kar badlega"), "ok": "yes"},
        {"k": "Fees vs SL", "v": f"risk ka {cr * 100:.0f}%" + ("" if c["fees"] else ", hisaab me nahi gini"), "ok": "yes" if cr <= c["maxCostR"] else "half"}] + [{"k": "Rok", "v": x, "ok": "no"} for x in no if not x.startswith("bharosa")])
    if not no: ev.append(f"📈 {NAME[kind].upper()}: {pair} {side}\nBharosa {pts}/5. {why}\n📒 Paper: {'entry' if market_now else 'entry tab jab price aaye'} {entry:.6g} · SL {sl:.6g} · risk ${tr['riskAmt']}\n" + ("Exit: SL ya subah 5:30 par." if kind == "day5" else "Exit candle dekh kar: cost to cost ya peeche chalta SL."))
    return tr

def run(pair, kind, k, cur, day=None, late=0, px=None):
    """k: band candles; cur: chalti candle ka samay. Khule trade aage badhao, phir naya signal dekho."""
    S, ev = B.S, []; n = 20 if kind == "swing" else 14; sec = market.TF[TF_[kind]][1]
    with B.LOCK:
        a = atrs(k, n); mine = [t for t in S["trades"] if t["src"] == "swing" and t["pair"] == pair and t.get("kind") == kind and t["status"] in ("PENDING", "OPEN")]
        for tr in mine:
            if k[0][0] > tr["lastT"] + sec: tr.update(status="GAP", closed=B.now(), closedAt=B.now()); continue       # PC lamba band tha: andaza mat lagao
            for i, b in enumerate(k):
                if b[0] > tr["lastT"] and tr["status"] in ("PENDING", "OPEN"): step(tr, b, a[i], ev, True, clean(k[:i + 1]), clean(k[:i]))
        live_ = [t for t in mine if t["status"] in ("PENDING", "OPEN")]; last = k[-1]
        pull = day_pull([x for x in day or [] if x[0] < last[0] // 86400 * 86400])
        same = [t for t in S["trades"] if t["src"] == "swing" and t["pair"] == pair and t.get("kind") == kind]
        def free(real): return not any(t["taken"] == real for t in live_) and not any(t["taken"] == real and t["status"] == "CLOSED" and t["closed"] >= last[0] for t in same)
        def go(d, entry, sl, why, size, mkt, ck=None):
            real = all(q[1] for q in ck) if ck else sum(1 for q in score(k, a, d, pull) if q[1]) >= S["cfg"]["minScore"]; ck = ck or score(k, a, d, pull)
            if free(real) and (real or not any(t["taken"] for t in live_)): new(pair, kind, d, last[0], entry, sl, why, size, mkt, ev, sec, ck)
        if kind == "day5":
            L = levels5(k, day or []); PLAN5[pair] = {"hi": L["hi"], "lo": L["lo"], "dir": 1 if L["pull"] > 0 else -1, "d0": L["d0"], "ok": .25 <= L["comp"] <= 1.2 and (L["d0"] // 86400 + 3) % 7 < 5, "done": any(t["taken"] and t["t"] >= L["d0"] for t in same)} if L else None
            d, ck = signal5(k, a, L); real = d and all(q[1] for q in ck)
            if d and S["cfg"]["day5"] and late < 600 and not any(t["taken"] == bool(real) and t["t"] >= L["d0"] for t in same):
                e = px or last[4]; go(d, e, e - d * L["half"], f"5m candle aaj ke {'upar' if d > 0 else 'neeche'} wale level {L['hi' if d > 0 else 'lo']:.6g} ke {'upar' if d > 0 else 'neeche'} band hui", 1, True, ck)
                if real: PLAN5[pair]["done"] = True
        elif kind == "swing":
            PLAN[pair] = dict(zip(("hi", "lo"), band(k)), t=B.now(), dir=0 if pull is None else 1 if pull > 0 else -1)
            d = breakout(k)
            if d and S["cfg"]["swing"] and late < 7200: go(d, px or last[4], last[4] - d * M * a[-1], f"4H candle pichhli {N} candle ke {'high ke upar' if d > 0 else 'low ke neeche'} band hui", 1, True)
        elif S["cfg"]["box1"]:
            r = indicator.read(k); g = next((x for x in r["box"] if x["i"] == len(k) - 1), None)
            if g:
                d = g["d"]; w = k[-5:]; at = a[-1]
                go(d, last[2] + .02 * at if d > 0 else last[3] - .02 * at, min(x[3] for x in w) - .1 * at if d > 0 else max(x[2] for x in w) + .1 * at, f"1H {'BUY' if d > 0 else 'SELL'} box bana", .5, False)
        B.save()
    for e in ev: B.tg(e)

def scan():
    c = B.S["cfg"]
    for kind in ("day5", "swing", "box1"):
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
                day = real_days(p, [x[:5] for x in market.klines(p, "D", 400, ttl=min(1800, B.now() % 86400))[0] if x[0] + 86400 <= cur])
                d["done"] = cur; run(p, kind, done, cur, day, late, now_[-1][4] if now_ else None)
            if now_ and act:
                ev = []; d["look"] = B.now()
                with B.LOCK:
                    for tr in B.S["trades"]:
                        if tr["src"] == "swing" and tr["pair"] == p and tr.get("kind") == kind and tr["status"] in ("PENDING", "OPEN"): step(tr, now_[-1], 0, ev, False, 0, clean(done))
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
