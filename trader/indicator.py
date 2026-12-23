# -*- coding: utf-8 -*-
"""9/21 EMA ke signal, app ke andar (Chrome / TradingView ke bina).
Niyam TradingView wale indicator ke signals ko 4300 candles par number se milakar nikale gaye hain:
BUY/SELL box 97 me se 95, triangle 154 me se 153 mile. Sirf BAND candle par signal: aakar gayab nahi hota."""
from market import atr

START, RUN, EXTEND, GAP = 5, 5, 30, 10     # cross ke baad pullback, pullback ki lambai, line ki umar, do triangle ke beech

def ema(c, n):
    a, out, e = 2 / (n + 1), [], None
    for x in c:
        e = x if e is None else e + (x - e) * a
        out.append(e)
    return out

def read(k):
    """k: band candles [[t,o,h,l,c],...]. Wapas: ema, cross, box, triangle, line (sab index me)."""
    n = len(k); o, h, l, c = ([x[i] for x in k] for i in (1, 2, 3, 4))
    f, s = ema(c, 9), ema(c, 21)
    cross = [(j, 1) if f[j] > s[j] and f[j - 1] <= s[j - 1] else (j, -1) for j in range(1, n)
             if (f[j] > s[j] and f[j - 1] <= s[j - 1]) or (f[j] < s[j] and f[j - 1] >= s[j - 1])]
    against = lambda j, d: (c[j] - o[j]) * d < 0
    top = lambda j, d: h[j] if d > 0 else -l[j]
    box, line = [], []
    for q, (x, d) in enumerate(cross):
        end = cross[q + 1][0] if q + 1 < len(cross) else n
        a = next((j for j in range(x, min(x + START + 1, end)) if against(j, d)), None)
        if a is None: continue
        r = 1
        while a + r < end and against(a + r, d): r += 1
        if a + r >= end or r > RUN: continue
        i0 = max(0, a - 1 if r >= 2 else a)
        b = max(range(i0, a + r), key=lambda j: (top(j, d), -j)); y = h[b] if d > 0 else l[b]
        hit = next((j for j in range(a + r, min(end, b + EXTEND + 1)) if (c[j] - y) * d > 0), None)
        line.append((b, hit if hit is not None else min(end - 1, b + EXTEND), y, d))
        if hit is not None:
            box.append({"i": hit, "d": d, "kind": "box", "since": hit - x, "pb": r, "leg": x - (cross[q - 1][0] if q else 0), "y": y})
    tri = []
    for d in (1, -1):
        p, last = None, -99
        for j in range(1, n):
            up = (f[j] - s[j]) * d > 0
            if p and not up: p = None
            fired = False
            if p:
                if (not against(j, d) and c[j] != o[j] and top_close(c[j], p[1], d) and (c[j] - f[j]) * d > 0 and (c[j] - s[j]) * d > 0
                        and (f[j] - f[j - 1]) * d > 0 and (s[j] - s[j - 1]) * d > 0 and j - p[0] <= 2 and j - last >= GAP):
                    tri.append({"i": j, "d": d, "kind": "tri", "since": j - p[0], "pb": 1, "leg": 0, "y": p[1]}); last = j; p = None; fired = True
                elif j - p[0] >= 2: p = None
            if p is None and not fired and up and against(j, d) and (l[j] <= f[j] if d > 0 else h[j] >= f[j]): p = (j, h[j] if d > 0 else l[j])
    tri.sort(key=lambda t: t["i"])
    return {"f": f, "s": s, "cross": cross, "box": box, "tri": tri, "line": line}

def trend_entry(k, d, ind=None):
    """Bias ki taraf entry: price EMA 21 tak pullback kare, phir band candle wapas trend ki taraf nikle.
    d: +1 BUY bias, -1 SELL bias. Sirf aakhri band candle dekhta hai."""
    n = len(k) - 1
    if n < 60: return None
    r = ind or read(k); f, s = r["f"], r["s"]; a = atr(k); m = lambda j, i: k[j][i] * d
    hi = lambda j: k[j][2] if d > 0 else -k[j][3]
    lo = lambda j: k[j][3] if d > 0 else -k[j][2]
    if not ((f[n] - s[n]) * d > 0 and (s[n] - s[n - 3]) * d > 0): return None              # 9/21 bhi usi taraf
    if not (m(n, 4) > m(n, 1) and m(n, 4) > f[n] * d and m(n, 4) > hi(n - 1)): return None    # wapas mudne wali candle
    back = [j for j in range(n - 4, n) if lo(j) <= s[j] * d + .15 * a]
    if not back or any(m(j, 4) < s[j] * d - a for j in range(n - 4, n)): return None         # EMA 21 chhua, par toota nahi
    if any(m(j, 4) > f[j] * d and m(j, 4) > hi(j - 1) and m(j, 4) > m(j, 1) for j in range(back[-1] + 1, n)): return None   # pehle hi nikal chuka
    return {"i": n, "d": d, "kind": "trend", "since": n - back[-1], "pb": n - back[0], "leg": 0, "y": hi(n - 1) * d}

def top_close(c, y, d):
    return (c - y) * d > 0

def plan(k, sg, rr=2.0):
    """Aapka niyam: entry signal candle ke thoda upar/neeche, SL pichhli 5 candle ke pullback ke paar."""
    i, d = sg["i"], sg["d"]; a = atr(k[:i + 1]); w = k[max(0, i - 4):i + 1]
    e = k[i][2] + .02 * a if d > 0 else k[i][3] - .02 * a
    sl = min(x[3] for x in w) - .1 * a if d > 0 else max(x[2] for x in w) + .1 * a
    b = k[i]; rng = (b[2] - b[3]) or 1e-12
    opp = ((b[2] - max(b[1], b[4])) if d > 0 else (min(b[1], b[4]) - b[3])) / rng * 100
    return {"side": "BUY" if d > 0 else "SELL", "t": b[0], "entry": e, "sl": sl, "tp": e + d * rr * abs(e - sl), "rr": rr, "within": 3, "shape": {"oppPct": opp}}
