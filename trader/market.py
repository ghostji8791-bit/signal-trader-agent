# -*- coding: utf-8 -*-
"""Bazaar ka data (Shark -> Binance -> Chrome extension), trend, aur future candles ka andaza."""
import json, time, threading, urllib.request, urllib.parse
import shark

TF = {"1": ("1m", 60), "5": ("5m", 300), "15": ("15m", 900), "60": ("1h", 3600), "240": ("4h", 14400), "D": ("1d", 86400)}
CONTRACTS = {}                 # Shark ke contracts (fees, precision)
EXT = {}                       # pair -> extension se aayi candles
PRICE = {}                     # pair -> {p, t, src}
_cache, _lock = {}, threading.Lock()
SRC_OK = {}                    # source -> aakhri baar kab chala

def sym(pair):
    """TradingView naam -> exchange naam. XAUUSD -> XAUUSDT, METAUSDT.P -> METAUSDT"""
    p = pair.upper().split(":")[-1].replace(".P", "")
    return p + "T" if p.endswith("USD") else p

def load_contracts():
    try:
        c = shark.exchange_info()
        if c: CONTRACTS.clear(); CONTRACTS.update(c)
    except Exception:
        pass
    return len(CONTRACTS)

def _binance(s, tf, n, end=None):
    u = "https://fapi.binance.com/fapi/v1/klines?" + urllib.parse.urlencode({"symbol": s, "interval": tf, "limit": n, **({"endTime": end} if end else {})})
    j = json.loads(urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "SignalTrader/2"}), timeout=10).read())
    return [[int(k[0] / 1000), float(k[1]), float(k[2]), float(k[3]), float(k[4]), float(k[5])] for k in j]

def add_ext(pair, bars):
    d = EXT.setdefault(pair, {})
    for b in bars: d[b[0]] = b[:5] + [0]
    if len(d) > 700:
        for k in sorted(d)[:-600]: del d[k]

def klines(pair, tf="5", n=500, ttl=4, prio=False):
    """[(t,o,h,l,c,v)], source"""
    key = (pair, tf, n)
    with _lock:
        c = _cache.get(key)
        if c and time.time() - c[0] < ttl: return c[1], c[2]
    iv, s = TF[tf][0], sym(pair)
    for src, fn in (("Shark", lambda: shark.klines(s, iv, n, prio=prio)), ("Binance", lambda: _binance(s, iv, n))):
        if src == "Shark" and CONTRACTS and s not in CONTRACTS: continue
        if time.time() < SRC_OK.get((src, s, "block"), 0): continue
        try:
            k = fn()
            if len(k) >= min(n, 5):
                PRICE[pair] = {"p": k[-1][4], "t": time.time(), "src": src}
                SRC_OK[src] = time.time()
                with _lock: _cache[key] = (time.time(), k, src)
                return k, src
        except Exception as e:
            if str(e) != "limit": SRC_OK[(src, s, "block")] = time.time() + 60
    if c: return c[1], c[2] + " (purana)"
    d = EXT.get(pair)
    if d:
        k = [d[t] for t in sorted(d)]
        if len(k) > 3 and abs((k[-1][0] - k[-2][0]) - TF[tf][1]) < 2: return k[-n:], "TradingView"
    return [], None

OLD = {}                       # (pair, tf) -> {t: candle}: chart peeche kheenchne ke liye purani history
def history(pair, tf, n):
    """Taaza 500 candles + jitni purani maangi. Ek baar me ek hi purana panna laate hain, taaki price limit na bhare."""
    k, src = klines(pair, tf, 500, ttl=4)
    if not k or src == "TradingView": return k, src
    d = OLD.setdefault((pair, tf), {}); st = TF[tf][1]
    if d and k[0][0] > max(d) + st * 3: d.clear()             # beech me khaali jagah ho to galat chart mat dikhao
    for x in k: d[x[0]] = x
    if n > len(d) and len(k) >= 400:
        end, s = min(d) * 1000 - 1, sym(pair)
        for fn in ((lambda: shark.klines(s, TF[tf][0], 500, end=end)) if src.startswith("Shark") else None, lambda: _binance(s, TF[tf][0], 500, end)):
            try:
                old = [x for x in fn() if x[0] < min(d)] if fn else []
                if old and old[-1][0] >= min(d) - st * 3:
                    for x in old: d[x[0]] = x
                    break
            except Exception: pass
    if len(d) > 4000:
        for t in sorted(d)[:-3500]: del d[t]
    return [d[t] for t in sorted(d)][-max(n, 500):], src

# ---------------------------------------------------------------- trend (extension wale hi niyam)
def trend(b):
    hi, lo = [], []
    for i in range(2, len(b) - 2):
        if all(b[i][2] > b[i - j][2] and b[i][2] >= b[i + j][2] for j in (1, 2)): hi.append(b[i][2])
        if all(b[i][3] < b[i - j][3] and b[i][3] <= b[i + j][3] for j in (1, 2)): lo.append(b[i][3])
    c = b[-1][4]
    if len(hi) < 2 or len(lo) < 2: return {"dir": 0, "why": "swing kam"}
    if c > hi[-1]: return {"dir": 1, "why": "last high toota"}
    if c < lo[-1]: return {"dir": -1, "why": "last low toota"}
    if hi[-1] > hi[-2] and lo[-1] > lo[-2]: return {"dir": 1, "why": "higher high + higher low"}
    if hi[-1] < hi[-2] and lo[-1] < lo[-2]: return {"dir": -1, "why": "lower high + lower low"}
    return {"dir": 0, "why": "range"}

def bias(pair):
    """Extension band ho to bhi 1D/4H/1H/15m ka bias khud nikalo."""
    got = {}
    for tf, n in (("D", 10), ("240", 120), ("60", 150), ("15", 150)):
        k, src = klines(pair, tf, n, ttl=240)
        if len(k) < 8 or src == "TradingView": return None
        got[tf] = k
    t, y = got["D"][-1], got["D"][-2]
    pdh, pdl, c = y[2], y[3], t[4]
    d, txt = 0, "PDH-PDL ke beech (range)"
    if c > pdh: d, txt = 1, "PDH toota, upar hai"
    elif c < pdl: d, txt = -1, "PDL toota, neeche hai"
    elif t[2] > pdh: d, txt = -0.5, "PDH fake break (wapas neeche)"
    elif t[3] < pdl: d, txt = 0.5, "PDL fake break (wapas upar)"
    h4, h1, m = trend(got["240"]), trend(got["60"]), trend(got["15"])
    big = d + h4["dir"] + h1["dir"]; sc = big + 0.5 * m["dir"]
    fin = "BUY" if sc >= 2 else "SELL" if sc <= -2 else "BUY (halka)" if sc >= 1 else "SELL (halka)" if sc <= -1 else "MIXED - ruko"
    note = ""
    if big >= 1.5 and m["dir"] < 0: note = "bada trend upar, 15m par pullback: 15m palatne do, phir BUY"
    if big <= -1.5 and m["dir"] > 0: note = "bada trend neeche, 15m par pullback: 15m palatne do, phir SELL"
    return {"t": time.time() * 1000, "pair": pair, "d": {"dir": d, "txt": txt, "pdh": pdh, "pdl": pdl, "price": c}, "h4": h4, "h1": h1, "m15": m, "score": sc, "final": fin, "note": note, "src": "app"}

def atr(b, n=14):
    r = [max(b[i][2] - b[i][3], abs(b[i][2] - b[i - 1][4]), abs(b[i][3] - b[i - 1][4])) for i in range(max(1, len(b) - n), len(b))]
    return sum(r) / len(r) if r else 0

# ---------------------------------------------------------------- future candles
def _med(a):
    a = sorted(a); n = len(a)
    return a[n // 2] if n % 2 else (a[n // 2 - 1] + a[n // 2]) / 2
def _q(a, q):
    a = sorted(a); i = q * (len(a) - 1); lo = int(i)
    return a[lo] + (a[min(lo + 1, len(a) - 1)] - a[lo]) * (i - lo)

def forecast(k, W=20, H=8, K=16):
    """Pichhli history me abhi jaisi chaal dhoondo (K sabse milti-julti jagah), uske baad kya hua tha
    wahi aage bana kar dikhao. Ye ANDAZA hai; band() 20%-80% ka daayra hai."""
    b = k[:-1] if len(k) > 60 else k          # aakhri candle abhi chal rahi hai
    n = len(b)
    if n < W + H + 60: return None
    tr = [0.0] + [max(b[i][2] - b[i][3], abs(b[i][2] - b[i - 1][4]), abs(b[i][3] - b[i - 1][4])) for i in range(1, n)]
    A, s = [0.0] * n, 0.0
    for i in range(1, n):
        s += tr[i] - (tr[i - 14] if i > 14 else 0)
        A[i] = s / min(i, 14)
    def feat(e):
        a = A[e] or 1e-12; c0 = b[e][4]
        return [(b[j][4] - c0) / a for j in range(e - W, e)] + [(b[j][4] - b[j][1]) / a for j in range(e - 4, e + 1)]
    now = feat(n - 1)
    ds = []
    for e in range(W + 14, n - 1 - H):
        f = feat(e)
        ds.append((sum((x - y) ** 2 * (0.4 + 0.6 * i / len(now)) for i, (x, y) in enumerate(zip(f, now))), e))
    ds.sort()
    pick = []
    for d, e in ds:                            # paas-paas ki jagah ek hi baar gino
        if all(abs(e - p) >= 4 for p in pick):
            pick.append(e)
            if len(pick) == K: break
    if len(pick) < 6: return None
    a0, c0 = A[n - 1], b[-1][4]
    step = b[-1][0] - b[-2][0]
    P = {e: [[(b[e + h][q] - b[e][4]) / (A[e] or 1e-12) for q in (1, 2, 3, 4)] for h in range(1, H + 1)] for e in pick}
    mid = [_med([P[e][h][3] for e in pick]) for h in range(H)]
    best = min(pick, key=lambda e: sum((P[e][h][3] - mid[h]) ** 2 for h in range(H)))     # beech wali chaal se sabse milta asli itihaas
    out, prev = [], c0
    for h in range(H):
        o, hi, lo, c = (c0 + v * a0 for v in P[best][h]); cs = [P[e][h][3] for e in pick]
        out.append({"t": b[-1][0] + step * (h + 1), "o": prev, "h": max(hi, prev, c), "l": min(lo, prev, c), "c": c, "lo": c0 + _q(cs, .2) * a0, "hi": c0 + _q(cs, .8) * a0})
        prev = c
    ups = sum(1 for e in pick if b[e + H][4] > b[e][4])
    return {"candles": out, "pUp": round(100 * ups / len(pick)), "k": len(pick), "base": c0, "t": b[-1][0], "H": H, "step": step}
