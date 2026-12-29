# -*- coding: utf-8 -*-
"""
Signal Trader - day trader ka dimaag (Python, sirf built-in libraries).
Chrome extension (aankh) TradingView se signal bhejta hai -> ye faisla karta hai:
  - Trade lena chahiye ya nahi (bias + fees + seekhe hue rules), har kadam "soch" me likhta hai
  - Paper trading: fees kaat kar, asli jaisi entry price par
  - Har loss ki wajah nikalta hai, saboot ke saath sujhav deta hai
  - Asli trade (Shark Exchange): sirf aapki har-trade permission se -> live.py
Desktop app: http://127.0.0.1:8765/app   (sirf isi PC se khulta hai)
"""
import json, os, sys, time, subprocess, threading, urllib.request, urllib.parse, datetime, traceback, secrets, shutil, mimetypes, math
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import market, live, shark, indicator, swing

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get("ST_BASE") or os.path.join(os.path.expanduser("~"), "Documents", "SignalTrader")
DATA = os.path.join(BASE, "data")
os.makedirs(DATA, exist_ok=True)
STATE_F = os.path.join(DATA, "state.json")
LOG_F = os.path.join(DATA, "brain.log")
# 8765 kabhi Windows ya koi doosra program rok leta hai (WinError 10013 / 10048), tab agla khaali wala. Extension aur app.py me bhi yahi list hai.
PORTS = [int(os.environ["ST_PORT"])] if os.environ.get("ST_PORT") else [8765, 8791, 18765, 28765, 38765, 47865]
PORT = PORTS[0]
try: VERSION = open(os.path.join(HERE, "..", "version.txt")).read().strip()
except Exception: VERSION = "dev"
TOKEN = secrets.token_urlsafe(24)          # har start par naya; sirf app ki apni window ko milta hai

LOCK = threading.RLock()

# ---------------------------------------------------------------- helpers
def now():
    return time.time()

def ist(t=None):
    # PC ka time India ka hai (IST)
    return datetime.datetime.fromtimestamp(t or now())

def today():
    return ist().strftime("%Y-%m-%d")

def log(msg):
    line = f"[{ist().strftime('%d/%m %H:%M:%S')}] {msg}"
    try:
        with open(LOG_F, "a", encoding="utf-8") as f:
            f.write(line + "\n")
        if os.path.getsize(LOG_F) > 2_000_000:
            os.replace(LOG_F, LOG_F + ".old")
    except Exception:
        pass

START_RULES = {"bias:counter": "skip", "rej:big": "skip", "time:night": "skip", "kind:tri": "skip"}   # pichhli research se
CFG = {"riskPct": 1.0, "rr": 2.0, "slMult": 1.0, "be": True, "takerPct": 0.05, "gst": 18.0, "slipPct": 0.01,
       "maxCostR": 0.35, "maxSame": 2, "dayStopR": 4.0, "coolN": 3, "coolMin": 60, "sound": True, "motion": True,
       "own": True, "tf5": True, "tf15": True, "tf60": True,
       "auto": True, "trendOnly": True, "trendTr": True, "swing": True, "box1": True, "minScore": 4, "half12": False, "day5": True, "fees": False}          # khud paper trade; sirf bias ki taraf; trend + pullback wali entry      # own: app khud 9/21 EMA ke signal nikale
CFG_LIM = {"riskPct": (0.1, 3), "rr": (1, 5), "slMult": (0.5, 3), "takerPct": (0, 0.5), "gst": (0, 30), "slipPct": (0, 0.2),
           "maxCostR": (0.05, 2), "maxSame": (1, 10), "dayStopR": (1, 20), "coolN": (2, 10), "coolMin": (0, 480), "minScore": (3, 5)}
DEFAULT_STATE = {
    "engine": 2,
    "acct": {"bal": 10000.0, "start": 10000.0, "riskPct": 1.0, "since": None},
    "curve": [],           # [t, balance]
    "cfg": {},
    "trades": [],          # har signal (liya ho ya skip) yahan; skip wale "shadow" hain - sirf seekhne ke liye
    "tags": {},            # tag -> {n, w, R, s2}
    "rules": dict(START_RULES),
    "userRules": {},       # aapke lagaye rules: tag -> skip / boost / off
    "learnLog": [], "thoughts": [], "done": [],
    "bias": {}, "lastPrice": {},
    "fc": [], "fcStat": {},   # future candles: andaza aur uska record
    "live": {}, "draw": {},
    "tg": {"token": None, "chatId": None},
    "sent": {}, "lastReport": None, "extCmd": None,
}

def fill(s):
    for k, v in DEFAULT_STATE.items():
        s.setdefault(k, json.loads(json.dumps(v)))
    s["cfg"] = {**CFG, **s["cfg"]}
    return s

RESET = "2026-12-29"          # aapne kaha "saara data erase karo": is tareekh ka reset ek hi baar chalega

def fresh(s):
    """Record, seekh, rules, marking, setting: sab zero. Telegram aur Shark ka connection waise hi. Purana sab data folder me backup."""
    n = 0
    while os.path.exists(b := os.path.join(DATA, f"backup_{RESET}{'_' + str(n) if n else ''}.json")): n += 1
    try: shutil.copy2(STATE_F, b)
    except OSError as e: log(f"Reset nahi kiya, backup nahi bana: {e}"); return s
    log(f"Sab data zero kiya. Purana backup: {b}")
    s = fill({k: s[k] for k in ("tg", "live", "ver") if k in s}); s["sent"].update(reset=RESET, resetMsg=1, v2=1)
    s["thoughts"] = [{"i": 1, "t": now(), "kind": "learn", "title": "Naya shuru", "text": "Purana record aur seekh hata di. Hisaab $10,000 se dobara shuru.", "ok": "info", "pair": None, "steps": None}]
    return s

def load():
    try:
        with open(STATE_F, encoding="utf-8") as f:
            s = json.load(f)
    except FileNotFoundError:
        return fill({"sent": {"reset": RESET}})
    except Exception:
        try: shutil.copy2(STATE_F, STATE_F + ".kharab")
        except Exception: pass
        return fill({})
    if s.get("engine") != 2:
        # Purana hisaab fees ke bina tha aur entry price asli se behtar maan leta tha. Use sambhal kar rakho,
        # naya sahi hisaab zero se shuru karo. Bias, Telegram, setting waise hi rahenge.
        try: shutil.copy2(STATE_F, os.path.join(DATA, "state_purana_v1.json"))
        except Exception: pass
        old = {"bal": s.get("acct", {}).get("bal"), "start": s.get("acct", {}).get("start"),
               "n": sum(1 for t in s.get("trades", []) if t.get("taken") and t.get("status") == "CLOSED")}
        s = fill({k: s[k] for k in ("bias", "lastPrice", "tg", "sent", "ver") if k in s})
        s["oldAcct"] = old; s.setdefault("sent", {})["reset"] = RESET
    s = fill(s)
    if s["sent"].get("reset") != RESET: s = fresh(s)
    if not s["sent"].get("r3"):          # 4300 candle ki jaanch: triangle akela kaam ka nahi. Chupchap dekhte rahenge, saboot badla to rule hatega
        s["rules"].setdefault("kind:tri", "skip"); s["sent"]["r3"] = 1
    if not s["sent"].get("r4"):          # BTC 2018-2026, 14,000+ box: 5m aur 15m fees ke baad har saal loss. Ab sirf record, trade nahi
        s["rules"]["tf:5"] = s["rules"]["tf:15"] = "skip"; s["sent"]["r4"] = 1
    return s

S = load()

def save():
    with LOCK:
        tmp = STATE_F + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(S, f, ensure_ascii=False)
        for i in range(5):
            try: os.replace(tmp, STATE_F); break
            except PermissionError: time.sleep(0.1)      # antivirus kabhi file pakad leta hai

def think(kind, title, text, ok="info", pair=None, steps=None):
    """Agent ki soch - app me line by line dikhti hai. Ye asli jaanch ka record hai, sajawat nahi."""
    with LOCK:
        i = S["thoughts"][-1]["i"] + 1 if S["thoughts"] else 1
        S["thoughts"] = (S["thoughts"] + [{"i": i, "t": now(), "kind": kind, "title": title, "text": text, "ok": ok, "pair": pair, "steps": steps}])[-80:]

# ---------------------------------------------------------------- telegram
def tg(text):
    tok, chat = S["tg"].get("token"), S["tg"].get("chatId")
    if not tok or not chat:
        log("Telegram token abhi nahi mila (extension se aayega)")
        return False
    try:
        data = urllib.parse.urlencode({"chat_id": chat, "text": text[:4000]}).encode()
        urllib.request.urlopen(f"https://api.telegram.org/bot{tok}/sendMessage", data=data, timeout=15).read()
        return True
    except Exception as e:
        log(f"Telegram error: {e}")
        return False

# ---------------------------------------------------------------- trader logic
ARROW = lambda x: "⬆️" if x > 0 else ("⬇️" if x < 0 else "↔️")

def bias_of(pair):
    b = S["bias"].get(pair)
    if not b or now() - b.get("t", 0) / 1000 > 3 * 3600:
        return None
    return b

def tags_for(sig):
    tags = [f"pair:{sig['pair']}", f"side:{sig['side']}"]
    b = bias_of(sig["pair"])
    if b:
        big = b["d"]["dir"] + b["h4"]["dir"] + b["h1"]["dir"]
        sgn = 1 if sig["side"] == "BUY" else -1
        if big * sgn >= 1.5:
            tags.append("bias:aligned")
        elif big * sgn <= -1.5:
            tags.append("bias:counter")
        else:
            tags.append("bias:mixed")
        tags.append("m15:" + ("with" if b["m15"]["dir"] * sgn > 0 else "against" if b["m15"]["dir"] * sgn < 0 else "flat"))
    else:
        tags.append("bias:none")
    opp = (sig.get("shape") or {}).get("oppPct")
    if opp is not None:
        tags.append("rej:big" if opp >= 50 else "rej:mid" if opp >= 30 else "rej:small")
    if sig.get("kind"):
        tags += [f"kind:{sig['kind']}", f"tf:{sig['tf']}"]
        if sig["kind"] == "box" and "pb" in sig: tags += ["pb:1" if sig["pb"] == 1 else "pb:2", "leg:long" if sig["leg"] >= 12 else "leg:short"]
    elif sig.get("res", 300) in (300, 900): tags.append("tf:5" if sig.get("res", 300) == 300 else "tf:15")     # TradingView chart wala signal
    h = ist(sig["t"])
    mins = h.hour * 60 + h.minute
    if 150 <= mins < 330:
        tags.append("time:night")
    elif 330 <= mins < 720:
        tags.append("time:asia")
    elif 720 <= mins < 1080:
        tags.append("time:london")
    else:
        tags.append("time:newyork")
    return tags, b

TAG_NAME = {
    "bias:aligned": "bade trend ke saath", "bias:counter": "bade trend ke ulta", "bias:mixed": "trend saaf nahi",
    "bias:none": "bias pata nahi", "rej:big": "badi ulti wick (50%+)", "rej:mid": "beech ki wick", "rej:small": "chhoti wick",
    "time:night": "raat 2:30-5:30", "time:asia": "subah (Asia)", "time:london": "London session", "time:newyork": "New York session",
    "m15:with": "15m bhi saath", "m15:against": "15m ulta (pullback)", "m15:flat": "15m range",
    "kind:box": "BUY/SELL box", "kind:tri": "triangle signal", "kind:trend": "trend + pullback", "mark:near": "aapki line entry ke paas", "mark:clear": "aapki lines se raasta saaf", "tf:5": "5m ka signal", "tf:15": "15m ka signal", "tf:60": "1H ka signal",
    "pb:1": "1 candle ka pullback", "pb:2": "2+ candle ka pullback", "leg:long": "cross se pehle lamba trend", "leg:short": "cross se pehle chhota trend",
}
def tname(t):
    return TAG_NAME.get(t) or (f"{t[5:]} pair" if t.startswith("pair:") else t.split(":", 1)[-1])

CRYPTO = ("BTC", "ETH", "SOL", "XRP", "BNB", "DOGE", "ADA", "LTC")

def cost_side(pair):
    """Ek taraf ka kharcha %: taker fee + GST + slippage. Shark ki asli fee mile to wahi."""
    c = S["cfg"]; f = shark.fee_pct(market.CONTRACTS.get(market.sym(pair)) or {})
    return (f if f is not None else c["takerPct"]) * (1 + c["gst"] / 100) + c["slipPct"]

def cost_R(pair, entry, exit_, risk):
    return cost_side(pair) / 100 * (entry + exit_) / risk if risk else 0

def rule_of(tag):
    u = S["userRules"].get(tag)
    return None if u == "off" else u or S["rules"].get(tag)

def expect(tags):
    """Record ke hisaab se is tarah ke trade ka ausat (R, fees kaat kar). Kam data ho to 0 ki taraf kheencho."""
    v = [(S["tags"][t]["R"] / (S["tags"][t]["n"] + 15), S["tags"][t]["n"]) for t in tags if S["tags"].get(t) and not t.startswith("side:")]
    return (round(sum(x for x, _ in v) / len(v), 2), max(n for _, n in v)) if v else (0.0, 0)

def levels(pair, t):
    """Aapki chart marking se price level: line, zone, trend line (us waqt ki jagah)."""
    out = []
    for d in S["draw"].get(pair, []):
        p, ty = d["p"], d["type"]
        if ty == "hline": out.append(p[0]["v"])
        elif ty == "rect" and min(p[0]["t"], p[1]["t"]) <= t: out += [p[0]["v"], p[1]["v"]]
        elif ty in ("trend", "ray") and p[0]["t"] != p[1]["t"]:
            a, z = sorted(p, key=lambda q: q["t"])
            if a["t"] <= t and (t <= z["t"] or (ty == "ray" and p[1]["t"] > p[0]["t"])): out.append(a["v"] + (z["v"] - a["v"]) * (t - a["t"]) / (z["t"] - a["t"]))
    return out

def decide(sig):
    tags, b = tags_for(sig)
    c, st, no, size = S["cfg"], [], [], 1.0
    def step(k, v, ok): st.append({"k": k, "v": v, "ok": ok})
    if sig.get("info"): step("Signal", sig["info"], "half" if sig["kind"] == "tri" else "yes")
    # 1. bada trend
    if b:
        al = "bias:aligned" in tags; ct = "bias:counter" in tags
        step("Bada trend (1D, 4H, 1H)", f"{b['final']}: {'saath hai' if al else 'ulta hai' if ct else 'saaf nahi'}", "yes" if al else "no" if ct else "half")
        m = b["m15"]["dir"] * (1 if sig["side"] == "BUY" else -1)
        step("15m ki chaal", "saath hai" if m > 0 else "abhi ulti hai" if m < 0 else "range", "yes" if m > 0 else "half")
        if "bias:mixed" in tags or m < 0: size = 0.5
    else:
        step("Bada trend", "data nahi mila, aadha size", "half"); size = 0.5
    side = b["final"].split(" ")[0] if b else None
    if c["trendOnly"]:
        if side != sig["side"]:
            no.append(f"bias {'abhi nahi bana' if not b else 'saaf nahi' if side == 'MIXED' else side + ' ka hai'}"); step("Bias ki taraf?", "nahi, isliye ye trade nahi", "no")
        else: step("Bias ki taraf?", f"haan, bias {b['final']} hai", "yes")
    lv = levels(sig["pair"], sig["t"])
    if lv:
        g = 1 if sig["side"] == "BUY" else -1; rk = abs(sig["entry"] - sig["sl"]); near = [v for v in lv if 0 < (v - sig["entry"]) * g < rk]
        tags.append("mark:near" if near else "mark:clear")
        step("Aapki marking", f"{near[0]:.6g} par aapki line raaste me hai, aadha size" if near else "raaste me koi line nahi", "half" if near else "yes")
        if near: size = 0.5
    # 2. signal candle
    opp = (sig.get("shape") or {}).get("oppPct")
    if opp is not None: step("Signal candle ki ulti wick", f"{round(opp)}%", "yes" if opp < 30 else "half" if opp < 50 else "no")
    # 3. seekhe hue rules
    bad = [t for t in tags if rule_of(t) == "skip"]; good = [t for t in tags if rule_of(t) == "boost"]
    if bad: no.append("record kharab: " + ", ".join(tname(t) for t in bad)); step("Seekhe hue rules", "mat lo: " + ", ".join(tname(t) for t in bad), "no")
    elif good: step("Seekhe hue rules", "achha record: " + ", ".join(tname(t) for t in good), "yes")
    else: step("Seekhe hue rules", "koi rok nahi", "yes")
    # 4. kharcha
    risk = abs(sig["entry"] - sig["sl"]); cr = cost_R(sig["pair"], sig["entry"], sig["sl"], risk)
    ok = cr <= c["maxCostR"]
    step("Fees vs SL", f"kharcha risk ka {cr * 100:.0f}% " + (f"(limit {c['maxCostR'] * 100:.0f}%)" if c["fees"] else "(hisaab me nahi gini)"), "yes" if ok else "no" if c["fees"] else "half")
    if not ok and c["fees"]: no.append(f"SL itna chhota hai ki fees hi risk ka {cr * 100:.0f}% kha jayegi")
    # 5. anushasan
    live_ = [t for t in S["trades"] if t["taken"] and t["status"] in ("PENDING", "OPEN")]
    same = [t for t in live_ if t["side"] == sig["side"] and (t["pair"] == sig["pair"] or (t["pair"].startswith(CRYPTO) and sig["pair"].startswith(CRYPTO)))]
    if len(same) >= c["maxSame"]:
        no.append(f"pehle se {len(same)} ek jaise {sig['side']} trade chal rahe"); step("Ek hi taraf ke trade", f"{len(same)} chal rahe, sab saath doob sakte hain", "no")
    td = [t for t in day_trades(ist().date()) if t["taken"] and t["status"] == "CLOSED"]
    dR = sum(t["R"] for t in td)
    if dR <= -c["dayStopR"]: no.append("aaj ki loss limit poori"); step("Aaj ki loss limit", f"{dR:+.1f}R, aaj bas", "no")
    td.sort(key=lambda t: t["closedAt"]); last = td[-c["coolN"]:]
    if len(last) == c["coolN"] and all(t["R"] < 0 for t in last) and now() - last[-1]["closedAt"] < c["coolMin"] * 60:
        no.append(f"lagataar {c['coolN']} loss ke baad aaram"); step("Loss ke baad aaram", f"{int(c['coolMin'] - (now() - last[-1]['closedAt']) / 60)} minute baaki", "no")
    ex, n = expect(tags)
    step("Mera record kya kehta hai", f"aise trade ka ausat {ex:+.2f}R ({n} trade)" if n >= 5 else "abhi data kam hai", "half" if n < 5 else "yes" if ex > 0 else "no")
    if not c["auto"]: no.append("khud paper trade band hai (aapne band kiya)")
    if no: return False, 0, tags, b, "; ".join(no), st
    if good and size >= 1 and ex > 0: size = 1.5
    why = "bada trend saath hai" if "bias:aligned" in tags else "trend saaf nahi, isliye aadha size"
    if good: why += "; achha record: " + ", ".join(tname(t) for t in good)
    return True, size, tags, b, why, st

def make_trade(sig, take, size, tags, why, src="signal"):
    risk = abs(sig["entry"] - sig["sl"])
    return {"id": secrets.token_hex(5), "key": sig.get("key") or f"{sig['pair']}|{sig['side']}|{sig['t']}", "src": src, "pair": sig["pair"], "side": sig["side"], "t": sig["t"], "entry": sig["entry"],
            "sl0": sig["sl"], "sl": sig["sl"], "tp": sig["tp"], "risk": risk, "rr": sig.get("rr", 2), "within": sig.get("within", 3), "res": sig.get("res", 300), "maxSec": sig.get("maxSec", 28800), "tf": sig.get("tf"), "kind": sig.get("kind"),
            "taken": take, "size": size, "riskAmt": round(S["acct"]["bal"] * S["cfg"]["riskPct"] / 100 * size, 2) if take else 0, "tags": tags, "why": why,
            "status": "PENDING", "barsSeen": 0, "lastT": sig["t"], "R": None, "gross": None, "pnl": 0, "opened": None, "closed": None, "closedAt": None,
            "be": False, "useBe": S["cfg"]["be"], "mfe": 0, "mae": 0, "v": None, "track": 0, "cause": None}

def on_signal(sig, src="signal"):
    key = sig.get("key") or f"{sig['pair']}|{sig['side']}|{sig['t']}"
    c = S["cfg"]
    with LOCK:
        if any(t["key"] == key for t in S["trades"]): return
        e, buy = sig["entry"], sig["side"] == "BUY"
        risk = (e - sig["sl"]) if buy else (sig["sl"] - e)
        if risk <= 0: return
        risk *= c["slMult"]; sg = 1 if buy else -1       # aapke maane hue sujhav (SL / target) yahan lagte hain
        sig = {**sig, "sl": e - sg * risk, "tp": e + sg * risk * c["rr"], "rr": c["rr"]}
        take, size, tags, b, why, steps = decide(sig)
        tr = make_trade(sig, take, size, tags, why, src)
        S["trades"].append(tr)
        if not take and sig.get("kind") == "tri": save(); return       # triangle bahut aate hain: chupchap record, message nahi
        nm = f"{sig['pair']} {sig['side']}" + (f" ({market.TF[sig['tf']][0]}{', trend' if sig['kind'] == 'trend' else ''})" if sig.get("tf") else "")
        think("signal", nm, ("LO: " if take else "MAT LO: ") + why, "yes" if take else "no", sig["pair"], steps)
        save()
    f = lambda x: float(f"{x:.6g}")
    if take:
        msg = (f"🧠 TRADER KI RAAY: {nm} → ✅ LO ({'pura' if size == 1 else 'aadha' if size < 1 else '1.5x'} size)\n"
               f"Kyun: {why}\n📒 Paper: risk ${tr['riskAmt']} · entry {f(tr['entry'])} · SL {f(tr['sl'])} · TP {f(tr['tp'])}")
    else:
        msg = f"🧠 TRADER KI RAAY: {nm} → ⛔ MAT LO\n{why}\n(Main chupchap dekhunga ki skip karna sahi tha ya nahi.)"
    log(msg.replace("\n", " | ")); tg(msg)
    if take and live.kind_ok(tr.get("kind")): live.propose(tr, sig.get("price") if src != "signal" else S["lastPrice"].get(sig["pair"]) or sig.get("price"))

def _hit(buy, h, l, sl, tp):
    if (l <= sl if buy else h >= sl): return "SL"        # dono chhue to SL maano (bura wala)
    if tp and (h >= tp if buy else l <= tp): return "TP"

def on_bars(pair, bars, src="signal"):
    """bars: [[t,o,h,l,c], ...]. Aakhri candle chal rahi hoti hai, use nahi ginte."""
    ev = []
    if not bars: return
    with LOCK:
        S["lastPrice"][pair] = bars[-1][4]
        for tr in S["trades"]:
            if tr["pair"] != pair or tr["src"] != src: continue
            if tr["status"] not in ("PENDING", "OPEN") and not tr["track"]: continue
            if bars[0][0] > tr["lastT"] and tr["status"] in ("PENDING", "OPEN") and tr["src"] != "app":
                tr.update(status="GAP", closed=now(), closedAt=now(), track=0)      # beech ka data hi nahi: andaza mat lagao
                think("gap", f"{pair} {tr['side']}", "PC band tha, beech ki candles nahi mili. Ye trade hisaab me nahi gina.", "info", pair); continue
            for x in bars[:-1]:
                if x[0] > tr["lastT"]:
                    tr["lastT"] = x[0]; step_bar(tr, *x[:5], ev)
                    if tr["status"] not in ("PENDING", "OPEN") and not tr["track"]: break
        save()
    for e in ev: tg(e)

def step_bar(tr, t, o, h, l, c, ev):
    buy = tr["side"] == "BUY"; sg = 1 if buy else -1
    if tr["status"] == "PENDING":
        tr["barsSeen"] += 1
        if tr["src"] == "app": hit, fill_ = l <= tr["entry"] <= h, tr["entry"]
        else:
            hit = h >= tr["entry"] if buy else l <= tr["entry"]
            fill_ = max(tr["entry"], o) if buy else min(tr["entry"], o)      # candle upar khuli to asli me mehnga hi milta
        if hit and abs(fill_ - tr["entry"]) > 0.5 * tr["risk"]:
            tr.update(status="NOENTRY", closed=t, closedAt=now(), noWhy="price entry se door khul gaya"); return
        if not hit:
            if tr["barsSeen"] >= tr["within"]: tr.update(status="NOENTRY", closed=t, closedAt=now(), noWhy=f"{tr['within']} candle me entry nahi aayi")
            return
        tr.update(status="OPEN", opened=t, entry=fill_, risk=abs(fill_ - tr["sl0"])); start_variants(tr)
        if tr["taken"]: ev.append(f"📒 PAPER: {tr['pair']} {tr['side']} entry ho gayi @ {tr['entry']}")
    if tr["status"] == "OPEN":
        r = tr["risk"]
        tr["mae"] = round(max(tr["mae"], sg * (tr["entry"] - (l if buy else h)) / r), 2)
        w = _hit(buy, h, l, tr["sl"], tr["tp"])
        if w == "SL":
            px = min(tr["sl"], o) if buy else max(tr["sl"], o)               # gap me SL se bhi bura bhav milta hai
            close_trade(tr, t, px, "BE" if tr["be"] else "SL", ev)
        elif w == "TP": close_trade(tr, t, tr["tp"], "TP", ev)
        else:
            tr["mfe"] = round(max(tr["mfe"], sg * ((h if buy else l) - tr["entry"]) / r), 2)
            if tr["useBe"] and not tr["be"] and tr["mfe"] >= 1:
                tr["be"] = True; tr["sl"] = tr["entry"]
                if tr["taken"]: ev.append(f"📒 PAPER: {tr['pair']} {tr['side']} 1:1 pahuncha, SL cost-to-cost kiya")
            if t - tr["opened"] >= tr.get("maxSec", 28800): close_trade(tr, t, c, "TIME", ev)
    elif tr["track"]:                                                        # band hone ke baad bhi dekho: SL chhota tha ya galat trade?
        tr["track"] -= 1; p = tr.get("post")
        if p and p["n"] < 24 and not p["tp"]:
            p["n"] += 1
            p["opp"] = round(max(p["opp"], sg * (tr["sl0"] - (l if buy else h)) / tr["risk"]), 2)
            if (h >= tr["tp"] if buy else l <= tr["tp"]): p["tp"] = True; p["oppAtTp"] = p["opp"]
            if p["n"] == 24 or p["tp"]: tr["cause"] = why_loss(tr)
    for k, v in (tr["v"] or {}).items():
        if v["R"] is None and tr["opened"] is not None:
            w = _hit(buy, h, l, v["sl"], v["tp"])
            if w: x = v["sl"] if w == "SL" else v["tp"]
            elif t - tr["opened"] >= tr.get("maxSec", 28800): x = c
            else:
                if v["be"] and sg * ((h if buy else l) - tr["entry"]) >= v["risk"]: v["sl"] = tr["entry"]
                continue
            v["R"] = round(sg * (x - tr["entry"]) / v["risk"] - (cost_R(tr["pair"], tr["entry"], x, v["risk"]) if S["cfg"]["fees"] else 0), 3)
    if tr["track"] and tr["status"] == "CLOSED" and all(v["R"] is not None for v in (tr["v"] or {}).values()) and (not tr.get("post") or tr["post"]["n"] >= 24 or tr["post"]["tp"]):
        tr["track"] = 0

def start_variants(tr):
    """Usi trade ko 4 aur tareekon se chupchap chalao: isi se saboot ke saath sujhav banta hai."""
    e, r, sg, rr = tr["entry"], tr["risk"], 1 if tr["side"] == "BUY" else -1, tr["rr"]
    mk = lambda risk, q, be: {"sl": e - sg * risk, "tp": e + sg * risk * q, "risk": risk, "be": be, "R": None}
    tr["v"] = {"sl15": mk(r * 1.5, rr, tr["useBe"]), "rr15": mk(r, 1.5, tr["useBe"]), "rr3": mk(r, 3, tr["useBe"]), "be": mk(r, rr, not tr["useBe"])}

def close_trade(tr, t, px, why, ev):
    sg = 1 if tr["side"] == "BUY" else -1
    gross = sg * (px - tr["entry"]) / tr["risk"]; gross = (gross + tr["half"]) / 2 if tr.get("half") else gross; cost = cost_R(tr["pair"], tr["entry"], px, tr["risk"]) + tr.get("fund", 0)
    R = round(gross - cost, 2)
    net = round(gross - cost, 2); R = R if S["cfg"]["fees"] else round(gross, 2)       # fees: aapne kaha khud dekhoge. Asli trade ka taala aur seekh phir bhi "net" se
    tr.update(net=net, status="CLOSED", closed=t, closedAt=now(), exit=why, exitPx=px, gross=round(gross, 2), cost=round(cost, 2), R=R)
    if tr["taken"]:
        tr["pnl"] = round(R * tr["riskAmt"], 2); S["acct"]["bal"] = round(S["acct"]["bal"] + tr["pnl"], 2)
        S["curve"] = (S["curve"] + [[now(), S["acct"]["bal"]]])[-3000:]
        icon = {"TP": "🎯", "SL": "🛑", "BE": "🟰", "TIME": "⏰", "HATH": "✋", "TRAIL": "🎯", "PALTA": "🔄", "DIN": "🌙"}.get(why, "•")
        ev.append(f"{icon} PAPER: {tr['pair']} {tr['side']} {why} → {R:+}R{" fees kaat kar" if S["cfg"]["fees"] else ""} ({tr['pnl']:+} $) · Balance ${S['acct']['bal']}")
        think("close", f"{tr['pair']} {tr['side']} band", f"{'Target' if why == 'TP' else 'SL' if why == 'SL' else 'Cost-to-cost' if why == 'BE' else 'Peeche chalta SL' if why == 'TRAIL' else 'Trend palta' if why == 'PALTA' else 'Din khatam' if why == 'DIN' else 'Band'}: {R:+}R (fees {cost:.2f}R)", "yes" if R > 0 else "no", tr["pair"])
    if tr["src"] != "app":
        for tag in tr["tags"]:
            s = S["tags"].setdefault(tag, {"n": 0, "w": 0, "R": 0.0, "s2": 0.0})
            s["n"] += 1; s["w"] += 1 if net > 0 else 0; s["R"] = round(s["R"] + net, 3); s["s2"] = round(s["s2"] + net * net, 3)
        learn()
    tr["track"] = 120 if tr["v"] else 24
    if R < 0: tr["post"] = {"tp": False, "opp": 0, "n": 0}

CAUSE = {
    "fees": ("Fees kha gayi", "Trade barabar chhoota ya halka profit tha, lekin fees ne loss bana diya."),
    "slchhota": ("SL chhota tha", "SL lagne ke baad price target tak chala gaya. Direction sahi thi, jagah kam di."),
    "wapas": ("Profit wapas de diya", "Trade 0.8R se zyada profit me gaya, phir palat kar SL laga."),
    "ulta": ("Bade trend ke ulta", "1D/4H/1H ka trend doosri taraf tha."),
    "range": ("Range me fansa", "Bada trend saaf nahi tha, market idhar-udhar ghoom raha tha."),
    "seedha": ("Seedha ulta gaya", "Entry ke baad price ek chauthai bhi saath nahi chala."),
    "aam": ("Aam loss", "Sab sahi tha, phir bhi SL laga. Har setup me kuch loss hote hain."),
}
def why_loss(tr):
    p = tr.get("post") or {}
    if (tr["gross"] or 0) >= -0.05 or tr["cost"] > 0.6: return "fees"
    if p.get("tp") and p.get("oppAtTp", 9) <= 1: return "slchhota"
    if tr["mfe"] >= 0.8: return "wapas"
    if "bias:counter" in tr["tags"]: return "ulta"
    if "bias:mixed" in tr["tags"]: return "range"
    if tr["mfe"] < 0.25: return "seedha"
    return "aam"

def stat(s):
    m = s["R"] / s["n"]; sd = math.sqrt(max(s["s2"] / s["n"] - m * m, 0.25)); return m, sd / math.sqrt(s["n"])

def learn():
    """Rule tabhi badalta hai jab saboot kaafi ho (ausat apni galti ki gunjaish se bada ho). 5-10 trade ke luck par nahi."""
    for tag, s in S["tags"].items():
        if s["n"] < 12 or tag.startswith("side:"): continue
        m, se = stat(s); old = new = S["rules"].get(tag)
        if m + 1.2 * se < 0: new = "skip"
        elif s["n"] >= 20 and m - 1.6 * se > 0.05: new = "boost"
        elif old == "skip" and m > 0.05: new = None
        elif old == "boost" and m < 0.05: new = None
        if new == old: continue
        if new: S["rules"][tag] = new
        else: S["rules"].pop(tag, None)
        q = f"({s['n']} trade, ausat {m:+.2f}R)"
        txt = {"skip": f"'{tname(tag)}' wale trade ab nahi lunga {q}", "boost": f"'{tname(tag)}' wale trade achhe chal rahe, size badhaunga {q}",
               None: f"'{tname(tag)}' ka rule hataya, ab normal {q}"}[new]
        S["learnLog"] = (S["learnLog"] + [{"t": now(), "txt": txt}])[-60:]
        think("learn", "Naya sabak", txt, "yes"); log("SEEKH: " + txt)

def suggestions():
    """Saboot wale sujhav. Lagana ya na lagana aapka faisla."""
    out, c = [], S["cfg"]
    ts = [t for t in S["trades"] if t["status"] == "CLOSED" and t["src"] != "app"]
    for k in ("sl15", "rr15", "rr3", "be"):
        d = [(t["v"][k]["R"] - t["R"]) for t in ts if t.get("v") and t["v"].get(k) and t["v"][k]["R"] is not None and abs(t["rr"] - c["rr"]) < .01 and t["useBe"] == c["be"]]
        if len(d) < 20: continue
        m = sum(d) / len(d); sd = math.sqrt(sum((x - m) ** 2 for x in d) / len(d)); se = sd / math.sqrt(len(d))
        if m <= 0.05 or m < 1.8 * se: continue
        ap = {"sl15": {"slMult": min(3, round(c["slMult"] * 1.5, 2))}, "rr15": {"rr": 1.5}, "rr3": {"rr": 3.0}, "be": {"be": not c["be"]}}[k]
        ttl = {"sl15": "SL thoda bada rakho (1.5 guna)", "rr15": "Target 1:1.5 kar do", "rr3": "Target 1:3 kar do", "be": "SL ko entry par lana " + ("band karo" if c["be"] else "chalu karo")}[k]
        out.append({"id": "v:" + k, "title": ttl, "why": f"{len(d)} trade par dono tareeke saath chala kar dekhe: har trade me ausat {m:+.2f}R behtar.", "cfg": ap, "gain": round(m, 2), "n": len(d)})
    for tag, s in S["tags"].items():
        if s["n"] < 8 or tag.startswith("side:") or rule_of(tag) == "skip" or S["userRules"].get(tag): continue
        m, se = stat(s)
        if m + .5 * se < -0.1: out.append({"id": "r:" + tag, "title": f"'{tname(tag)}' wale trade band karo", "why": f"{s['n']} trade me {s['n'] - s['w']} loss, ausat {m:+.2f}R.", "rule": [tag, "skip"], "gain": round(-m, 2), "n": s["n"]})
    by = {}
    for t in ts[-300:]: by.setdefault(t["pair"], []).append(t["cost"])
    for p, v in by.items():
        a = sum(v) / len(v)
        if len(v) >= 8 and a > 0.3 and rule_of("pair:" + p) != "skip": out.append({"id": "c:" + p, "title": f"{p} par fees bhaari hai", "why": f"Har trade me ausat {a:.2f}R sirf fees me jata hai. Bade timeframe ke signal me ye kam hota hai, ya is pair ko band karo.", "rule": ["pair:" + p, "skip"], "gain": round(a, 2), "n": len(v)})
    done = {d["id"] for d in S["done"] if now() - d["t"] < 3 * 86400}
    return sorted([x for x in out if x["id"] not in done], key=lambda x: -x["gain"])[:6]

# ---------------------------------------------------------------- aapke khud ke paper trade
def app_order(d):
    pair, side = d["pair"], d["side"]
    k, src = market.klines(pair, "1", 60, ttl=2)
    px = k[-1][4] if k else S["lastPrice"].get(pair)
    if not px: raise ValueError("Is pair ka price abhi nahi mil raha")
    if not k: raise ValueError("Is pair ki 1m candles nahi mil rahi, trade ka hisaab nahi rakh paunga")
    e = float(d.get("entry") or px); sl, tp = float(d["sl"]), float(d["tp"])
    buy = side == "BUY"
    if (sl >= e or tp <= e) if buy else (sl <= e or tp >= e): raise ValueError("BUY me SL neeche aur target upar hota hai. SELL me ulta. SL/target theek karo.")
    r = abs(e - sl)
    tr = make_trade({"pair": pair, "side": side, "t": k[-1][0], "entry": e, "sl": sl, "tp": tp, "rr": round(abs(tp - e) / r, 2), "within": 240, "res": 60},
                    True, 1.0, [f"pair:{pair}"], "Aapka khud ka trade", "app")
    tr["riskAmt"] = round(S["acct"]["bal"] * min(max(float(d.get("riskPct") or 1), .1), 5) / 100, 2); tr["useBe"] = bool(d.get("be"))
    tr["key"] = "app|" + tr["id"]
    with LOCK:
        if not d.get("entry"): tr.update(status="OPEN", opened=k[-1][0])
        S["trades"].append(tr); think("manual", f"{pair} {side}", f"Aapka paper trade darj kiya. Fees risk ka {cost_R(pair, e, sl, r) * 100:.0f}% hai.", "info", pair); save()
    return tr

def app_close(tid):
    with LOCK:
        tr = next((t for t in S["trades"] if t["id"] == tid and t["status"] in ("OPEN", "PENDING")), None)
        if not tr: raise ValueError("Ye trade ab chalu nahi hai")
        ev = []
        if tr["status"] == "PENDING": tr.update(status="NOENTRY", closed=now(), closedAt=now(), noWhy="aapne radd kiya")
        else: close_trade(tr, now(), S["lastPrice"].get(tr["pair"]) or tr["entry"], "HATH", ev); tr["cause"] = why_loss(tr) if tr["R"] < 0 else None
        save()
    for e in ev: tg(e)

# ---------------------------------------------------------------- reports
def day_trades(day):
    return [t for t in S["trades"] if t.get("closedAt") and ist(t["closedAt"]).date() == day]

def all_rules():
    return {t: rule_of(t) for t in {**S["rules"], **S["userRules"]} if rule_of(t)}

def morning_plan():
    if not S["bias"]:
        return None
    lines = ["🌅 AAJ KA PLAN (day trader)"]
    for p, b in S["bias"].items():
        side = "sirf BUY dekho" if b["final"].startswith("BUY") else "sirf SELL dekho" if b["final"].startswith("SELL") else "abhi ruko, range hai"
        lines.append(f"• {p}: {side} | 1D: {b['d']['txt']} | PDH {round(b['d']['pdh'], 2)} / PDL {round(b['d']['pdl'], 2)}")
    rules = [f"{tname(k)} → {'mat lo' if v == 'skip' else 'size badhao'}" for k, v in all_rules().items()]
    if rules:
        lines.append("\n📏 Mere rules: " + "; ".join(rules))
    return "\n".join(lines)

def evening_report(day=None):
    day = day or ist().date()
    ts = day_trades(day)
    taken = [t for t in ts if t["taken"] and t["status"] == "CLOSED"]
    shadow = [t for t in ts if not t["taken"] and t["status"] == "CLOSED"]
    noentry = [t for t in ts if t["status"] == "NOENTRY"]
    pnl = round(sum(t["pnl"] for t in taken), 2)
    w = sum(1 for t in taken if t["R"] > 0); l = sum(1 for t in taken if t["R"] < 0)
    out = [f"🧠 TRADER REPORT ({day.strftime('%d %b')})",
           f"Paper trade liye: {len(taken)} → {w} win, {l} loss, {len(taken) - w - l} cost-to-cost",
           f"Aaj ka P&L ({'fees kaat kar' if S['cfg']['fees'] else 'bina fees'}): {pnl:+} $ ({sum(t['R'] for t in taken):+.1f}R) · Balance ${S['acct']['bal']} (shuru ${S['acct']['start']})"]
    byp = {}
    for t in taken:
        d = byp.setdefault(t["pair"], [0, 0, 0.0]); d[0] += 1; d[1] += t["R"] > 0; d[2] += t["R"]
    if byp:
        out.append("\nPair wise:")
        for p, (n, ww, R) in byp.items():
            out.append(f"• {p}: {n} trade, {ww} win, {n - ww} loss/BE, {R:+.1f}R")
    if shadow:
        sl = sum(1 for t in shadow if t["R"] < 0)
        good = sum(1 for t in shadow if t["R"] > 0)
        out.append(f"\nJo trade maine SKIP kiye: {len(shadow)} → {sl} SL lagta, {good} profit deta. "
                   + ("Skip karna sahi raha ✅" if sl >= good else "Kuch achhe trade chhoot gaye ⚠️"))
    if noentry:
        out.append(f"Entry nahi mili (3 candle me price nahi aaya): {len(noentry)}")
    learned = [x["txt"] for x in S["learnLog"] if ist(x["t"]).date() == day]
    out.append("\n📚 MAINE SEEKHA:")
    if learned:
        out += ["• " + x for x in learned]
    else:
        best = sorted([(v["R"] / v["n"], k, v) for k, v in S["tags"].items() if v["n"] >= 5 and not k.startswith(("pair:", "side:"))])
        if best:
            hi, lo = best[-1], best[0]
            out.append(f"• Sabse achha: {tname(hi[1])} ({hi[2]['n']} trade, avg {hi[0]:+.2f}R)")
            out.append(f"• Sabse kharab: {tname(lo[1])} ({lo[2]['n']} trade, avg {lo[0]:+.2f}R)")
        else:
            out.append("• Abhi data kam hai, kuch din me seekh pakki hogi.")
    cs = {}
    for t in taken:
        if t["R"] < 0 and t.get("cause"): cs[t["cause"]] = cs.get(t["cause"], 0) + 1
    if cs: out.append("\n🩺 LOSS KYUN HUE:"); out += [f"• {CAUSE[k][0]}: {n}" for k, n in sorted(cs.items(), key=lambda x: -x[1])]
    sg = suggestions()
    if sg: out.append("\n💡 SUJHAV (app me ek click se lagao):"); out += [f"• {x['title']}: {x['why']}" for x in sg[:3]]
    out.append("(Ye paper trading hai - nakli paise. Asli trade aapka faisla.)")
    return "\n".join(out)

def hourly_report():
    t1 = now(); t0 = t1 - 3600
    with LOCK:
        sig = [t for t in S["trades"] if t0 <= t["t"] < t1 + 60]
        closed = [t for t in S["trades"] if t.get("closed") and t0 <= t["closedAt"] <= t1 and t["status"] == "CLOSED"]
        opened = [t for t in S["trades"] if t["taken"] and t["status"] == "OPEN"]
    d = ist()
    o = [f"⏰ GHANTE KI REPORT ({(d - datetime.timedelta(hours=1)).strftime('%H:%M')}–{d.strftime('%H:%M')})"]
    if sig:
        o.append(f"Naye signal: {len(sig)}")
        for t in sig:
            o.append(f"• {t['pair']} {t['side']} → {'✅ liya' if t['taken'] else '⛔ skip'} ({t['why'][:60]})")
    else:
        o.append("Naye signal: koi nahi")
    tk = [t for t in closed if t["taken"]]
    if tk:
        o.append("Band hue paper trade:")
        for t in tk:
            o.append(f"• {t['pair']} {t['side']} {t['exit']} {t['R']:+}R ({t['pnl']:+} $)")
    sh = [t for t in closed if not t["taken"]]
    if sh:
        o.append(f"Skip wale jo band hue: {len(sh)} → {sum(1 for t in sh if t['R'] < 0)} SL lagta, {sum(1 for t in sh if t['R'] > 0)} profit deta")
    if opened:
        o.append("Chal rahe: " + ", ".join(f"{t['pair']} {t['side']}{' (CtC)' if t['be'] else ''}" for t in opened))
    s = summary()
    o.append(f"Balance ${s['bal']} · Aaj {s['todayN']} trade, {s['todayW']} win, {s['todayR']:+}R")
    bl = [f"{p}:{b['final'].split(' ')[0]}" for p, b in S["bias"].items() if not b["final"].startswith("MIXED")]
    if bl:
        o.append("Bias: " + ", ".join(bl))
    return "\n".join(o)

def push_github(path, text):
    """Report GitHub par bhi rakho, taaki Claude chat me padh sake. Token: data/github_token.txt (sirf aapke PC par)."""
    tf = os.path.join(DATA, "github_token.txt")
    if not os.path.exists(tf):
        return False
    try:
        import base64
        tok = open(tf, encoding="utf-8").read().strip()
        url = f"{GH_URL}/repos/ghostji8791-bit/signal-trader-agent/contents/{path}?ref=reports"
        h = {"Authorization": f"Bearer {tok}", "Accept": "application/vnd.github+json", "User-Agent": "signal-trader"}
        sha = None
        try:
            sha = json.loads(urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=20).read())["sha"]
        except Exception:
            pass
        body = {"message": f"report {ist().strftime('%d/%m %H:%M')}", "content": base64.b64encode(text.encode("utf-8")).decode(), "branch": "reports"}
        if sha:
            body["sha"] = sha
        req = urllib.request.Request(url.split("?")[0], data=json.dumps(body).encode(), headers=h, method="PUT")
        urllib.request.urlopen(req, timeout=20).read()
        gh_state("ok"); return True
    except Exception as e:
        log(f"GitHub report error: {e}")
        c = getattr(e, "code", 0)
        gh_state("Token galat hai, adhoora copy hua ya khatam ho gaya. Naya token banao." if c == 401 else
                 "Token me 'Contents: Read and write' nahi hai, ya repo signal-trader-agent chuna nahi gaya." if c in (403, 404) else
                 f"Internet ya GitHub ki dikkat ({e}).")
        return False

GH_URL, GH_T = "https://api.github.com", {"t": 0}
def gh_state(s):
    """Report GitHub par gayi ya nahi: haal badle tabhi Telegram par batao, baar baar nahi."""
    if S["sent"].get("gh") == s: return
    S["sent"]["gh"] = s; save()
    tg("✅ GitHub par report pahunch gayi. Ab har ghante report Claude chat me bhi aayegi." if s == "ok" else
       f"⚠️ GitHub par report nahi gayi.\nWajah: {s}\nTheek karte hi main khud 3 minute me dobara try karunga.")

def gh_retry():
    """Token hai par pichhli baar report nahi gayi: har 3 minute me khud dobara."""
    if S["sent"].get("gh") != "ok" and now() - GH_T["t"] >= 180 and os.path.exists(os.path.join(DATA, "github_token.txt")):
        GH_T["t"] = now(); push_github("reports/latest.md", hourly_report())

def scheduler():
    while True:
        try:
            d = ist(); day = d.strftime("%Y-%m-%d")
            if d.hour == 9 and S["sent"].get("plan") != day and S["bias"]:
                txt = morning_plan()
                if txt and tg(txt):
                    S["sent"]["plan"] = day; save()
            hk = d.strftime("%Y-%m-%d %H")
            if d.minute >= 1 and S["sent"].get("hour") != hk:
                S["sent"]["hour"] = hk; save()
                txt = hourly_report()
                S["lastHourly"] = {"t": now(), "text": txt}
                tg(txt)
                push_github("reports/latest.md", txt)
            gh_retry()
            if d.hour == 21 and S["sent"].get("report") != day:
                txt = evening_report()
                S["lastReport"] = {"t": now(), "text": txt}
                push_github("reports/evening.md", txt)
                if tg(txt):
                    S["sent"]["report"] = day
                save()
            # 60 din se purane trades hatao
            cut = now() - 60 * 86400
            with LOCK:
                S["trades"] = [t for t in S["trades"] if t["t"] > cut]
        except Exception:
            log("scheduler: " + traceback.format_exc())
        time.sleep(30)

CONN = {"ext": 0, "bars": 0, "own": 0}
SCAN = {}                # (pair, tf) -> aakhri jaanchi hui candle

def own_scan():
    """App ka apna signal: har candle band hote hi 9/21 EMA ke niyam jaancho. Ek baar me ek pair, taaki price limit na bhare."""
    c = S["cfg"]
    if not c["own"]: return
    for tf in ("5", "15", "60"):
        if not c["tf" + tf]: continue
        sec = market.TF[tf][1]; cur = int(now()) // sec * sec
        if now() - cur < 4: continue
        for p in pairs():
            d = SCAN.setdefault((p, tf), {"done": 0, "try": 0})
            if d["done"] == cur or now() < d["try"]: continue
            d["try"] = now() + 20
            k, src = market.klines(p, tf, 500, ttl=3)
            if len(k) < 120 or not src or "purana" in src or src == "TradingView":
                if now() - cur > 90: d["done"] = cur            # is pair ka exchange data nahi: extension wala signal chalega
                return
            band = [x for x in k if x[0] < cur]
            if band[-1][0] != cur - sec:
                if now() - cur > 60: d["done"] = cur            # market band hai
                return
            d.update(done=cur, ok=now()); CONN["own"] = now()
            on_bars(p, [x[:5] for x in band] + [[cur, band[-1][4]] + [band[-1][4]] * 3], "auto" + tf)
            r = indicator.read(band); n = len(band) - 1
            sigs = [g for g in r["box"] + r["tri"] if g["i"] == n]
            bi = bias_of(p); bd = {"BUY": 1, "SELL": -1}.get((bi or {}).get("final"), 0)       # sirf saaf bias, "halka" nahi
            if c["trendTr"] and tf != "5" and bd and not any(g["kind"] == "box" and g["d"] == bd for g in sigs):
                g = indicator.trend_entry(band, bd, r)
                if g and not any(t["pair"] == p and t.get("kind") == "trend" and t.get("tf") == tf and cur - t["t"] < 8 * sec for t in S["trades"]): sigs.append(g)
            if tf == "60" and c["box1"] and swing.ok_pair(p): sigs = [g for g in sigs if g["kind"] != "box"]       # 1H box ab swing.py sambhalta hai
            for sg in sigs:
                nm = "Green" if sg["d"] > 0 else "Red"
                info = f"{market.TF[tf][0]} par price EMA 21 tak aaya aur wapas {'upar' if sg['d'] > 0 else 'neeche'} close hua" if sg["kind"] == "trend" else f"{market.TF[tf][0]} par {nm} X ke {sg['since']} candle baad, {sg['pb']} candle ka pullback toota" if sg["kind"] == "box" else f"{market.TF[tf][0]} par triangle: EMA 9 chhukar {sg['since']} candle me wapas"
                x = indicator.plan(band, sg, c["rr"])
                on_signal({**x, **{q: sg[q] for q in ("kind", "pb", "leg")}, "pair": p, "tf": tf, "res": sec, "maxSec": sec * 96, "info": info, "price": band[-1][4], "key": f"{p}|{x['side']}|{x['t']}|{tf}|{sg['kind']}"}, "auto" + tf)
            return

def feed():
    """Peeche chalne wale kaam: price, bias (extension band ho to), aapke trade, future candles ka record, asli trade ki nigrani."""
    n, last = 0, {}
    def due(k, sec):
        if now() - last.get(k, 0) >= sec: last[k] = now(); return True
    while True:
        try:
            if not market.CONTRACTS and due("ct", 120) or due("ct6h", 21600): market.load_contracts()
            live.watch(); own_scan()
            swing.scan()
            if live.API["c"] and (live.L()["on"] or now() - UI["seen"] < 60): live.refresh()
            if due("app", 15):
                with LOCK: ps = {t["pair"]: min(x["lastT"] for x in S["trades"] if x["pair"] == t["pair"] and x["src"] == "app" and (x["status"] in ("PENDING", "OPEN") or x["track"]))
                                 for t in S["trades"] if t["src"] == "app" and (t["status"] in ("PENDING", "OPEN") or t["track"])}
                for p, lt in ps.items():
                    k, src = market.klines(p, "1", min(1400, max(60, int((now() - lt) / 60) + 5)), ttl=10)
                    if k and "purana" not in (src or ""): on_bars(p, [x[:5] for x in k], "app")
            if due("px", 7) and now() - UI["seen"] < 120:
                ps = pairs(); n += 1
                if ps: market.klines(ps[n % len(ps)], "1", 60, ttl=20)
            if due("bias", 30):
                old = [p for p in pairs() if now() - S["bias"].get(p, {}).get("t", 0) / 1000 > 900]
                if old:
                    x = market.bias(old[int(now()) % len(old)])
                    if x: put_bias({x["pair"]: x})
            if due("fc", 60): score_fc()
        except Exception:
            log("feed: " + traceback.format_exc())
        time.sleep(3)

def pairs():
    ps = list(dict.fromkeys([*S["bias"], *S["lastPrice"]]))
    return ps or ["XAUUSD", "BTCUSD", "ETHUSD", "SOLUSDT", "XRPUSD", "BNBUSD"]

def put_bias(data):
    with LOCK:
        for p, x in data.items():
            o = S["bias"].get(p)
            if o and o["final"] != x["final"]:
                think("bias", f"{p} ka rukh badla", f"{o['final']} se {x['final']}. 1D: {x['d']['txt']}. 4H {x['h4']['why']}, 1H {x['h1']['why']}.", "info", p)
            if not o or x["t"] >= o.get("t", 0): S["bias"][p] = x
        save()

# ---- future candles: andaza lagao, baad me khud ko number do
def make_fc(pair, tf, k):
    f = market.forecast(k)
    if not f: return None
    key = f"{pair}|{tf}|{f['t']}"
    f["dir"] = 1 if f["pUp"] >= 60 else -1 if f["pUp"] <= 40 else 0
    with LOCK:
        if not any(x["key"] == key for x in S["fc"]):
            S["fc"] = (S["fc"] + [{"key": key, "pair": pair, "tf": tf, "t": f["t"], "base": f["base"], "dir": f["dir"], "end": f["t"] + f["step"] * f["H"], "lo": f["candles"][-1]["lo"], "hi": f["candles"][-1]["hi"]}])[-400:]
    s = S["fcStat"].get(tf) or {"n": 0, "w": 0, "bn": 0, "bw": 0}
    return {**f, "stat": s}

def score_fc():
    for x in list(S["fc"]):
        if now() < x["end"] + market.TF[x["tf"]][1] + 5: continue
        k, src = market.klines(x["pair"], x["tf"], 500, ttl=50)
        m = {b[0]: b[4] for b in k}
        with LOCK:
            if x["end"] in m:
                s = S["fcStat"].setdefault(x["tf"], {"n": 0, "w": 0, "bn": 0, "bw": 0}); e = m[x["end"]]
                if x["dir"]: s["n"] += 1; s["w"] += 1 if (e - x["base"]) * x["dir"] > 0 else 0
                s["bn"] += 1; s["bw"] += 1 if x["lo"] <= e <= x["hi"] else 0
                S["fc"].remove(x)
            elif now() - x["end"] > 86400: S["fc"].remove(x)
        return      # ek baar me ek hi, taaki price limit na bhare

def summary():
    with LOCK:
        today = ist().date()
        ts = [t for t in day_trades(today) if t["taken"] and t["status"] == "CLOSED"]
        open_ = [{"pair": t["pair"], "side": t["side"], "status": t["status"], "entry": t["entry"], "sl": t["sl"], "tp": t["tp"],
                  "be": t["be"], "size": t["size"]} for t in S["trades"] if t["taken"] and t["status"] in ("PENDING", "OPEN")]
        return {"version": VERSION, "bal": S["acct"]["bal"], "start": S["acct"]["start"],
                "todayR": round(sum(t["R"] for t in ts), 2), "todayPnl": round(sum(t["pnl"] for t in ts), 2),
                "todayN": len(ts), "todayW": sum(1 for t in ts if t["R"] > 0), "open": open_,
                "rules": {tname(k): v for k, v in all_rules().items()}, "extCmd": S["extCmd"],
                "learn": [x["txt"] for x in S["learnLog"][-5:]],
                "lastReport": S["lastReport"]}

def text_cmd(cmd):
    if cmd == "paper":
        s = summary()
        o = [f"📒 PAPER ACCOUNT: ${s['bal']} (shuru ${s['start']})",
             f"Aaj: {s['todayN']} trade, {s['todayW']} win, {s['todayR']:+}R ({s['todayPnl']:+} $)"]
        for t in s["open"]:
            o.append(f"• {t['pair']} {t['side']} {t['status']} entry {t['entry']} SL {t['sl']} TP {t['tp']}{' (cost-to-cost)' if t['be'] else ''}")
        return "\n".join(o)
    if cmd == "rules":
        r = [f"• {tname(k)} → {'MAT LO' if v == 'skip' else 'size badhao'}" for k, v in all_rules().items()]
        st = sorted(S["tags"].items(), key=lambda kv: -kv[1]["n"])[:12]
        o = ["🧠 TRADER KE RULES:"] + (r or ["(koi nahi)"]) + ["\n📊 Record (tag: trade, win, avg R):"]
        o += [f"• {tname(k)}: {v['n']}, {v['w']} win, {v['R'] / v['n']:+.2f}R" for k, v in st if v["n"]]
        return "\n".join(o)
    if cmd == "report":
        return evening_report()
    if cmd == "plan":
        return morning_plan() or "Bias abhi nahi aaya."
    return "Commands: /paper /trader /plan /treport"

# ---------------------------------------------------------------- desktop app ka data
UI = {"seen": 0}

def slim(t):
    return {k: t.get(k) for k in ("id", "src", "tf", "kind", "pair", "side", "t", "entry", "sl", "sl0", "tp", "rr", "taken", "size", "riskAmt", "why", "status", "R", "gross", "cost", "pnl", "opened", "closed", "closedAt", "exit", "exitPx", "be", "mfe", "mae", "cause", "noWhy")}

def upnl(t):
    p = market.PRICE.get(t["pair"]) if t["src"] != "signal" else None
    px = p["p"] if p else S["lastPrice"].get(t["pair"])
    if t["status"] != "OPEN" or not px: return None
    R = (1 if t["side"] == "BUY" else -1) * (px - t["entry"]) / t["risk"] - (cost_R(t["pair"], t["entry"], px, t["risk"]) if S["cfg"]["fees"] else 0)
    return {"px": px, "R": round(R, 2), "usd": round(R * t["riskAmt"], 2)}

def app_state():
    UI["seen"] = now()
    with LOCK:
        ts = S["trades"]; cl = [t for t in ts if t["taken"] and t["status"] == "CLOSED"]
        td = [t for t in cl if ist(t["closedAt"]).date() == ist().date()]
        causes = {}
        for t in ts:
            if t["status"] == "CLOSED" and t["R"] < 0 and t.get("cause"): causes[t["cause"]] = causes.get(t["cause"], 0) + 1
        sh = [t for t in ts if not t["taken"] and t["status"] == "CLOSED"]
        w, l = sum(t["R"] for t in cl if t["R"] > 0), -sum(t["R"] for t in cl if t["R"] < 0)
        return {
            "version": VERSION, "now": now(), "acct": S["acct"], "old": S.get("oldAcct"), "curve": S["curve"][-600:],
            "today": {"n": len(td), "w": sum(1 for t in td if t["R"] > 0), "R": round(sum(t["R"] for t in td), 2), "usd": round(sum(t["pnl"] for t in td), 2)},
            "all": {"n": len(cl), "w": sum(1 for t in cl if t["R"] > 0), "R": round(sum(t["R"] for t in cl), 2), "pf": round(w / l, 2) if l else None, "fees": round(sum(t["cost"] for t in cl), 2)},
            "skip": {"n": len(sh), "saved": sum(1 for t in sh if t["R"] < 0), "missed": sum(1 for t in sh if t["R"] > 0), "R": round(sum(t["R"] for t in sh), 2)},
            "open": [{**slim(t), "u": upnl(t)} for t in ts if t["taken"] and t["status"] in ("PENDING", "OPEN")],
            "pairs": [{"p": p, "bias": S["bias"].get(p), "px": (market.PRICE.get(p) or {}).get("p") or S["lastPrice"].get(p), "cost": round(cost_side(p) * 2, 3), "sw": swing.PLAN.get(p), "d5": swing.PLAN5.get(p)} for p in pairs()], "swing": swing.public(),
            "thoughts": S["thoughts"][-40:], "learn": S["learnLog"][-20:][::-1], "causes": [{"k": k, "n": n, "name": CAUSE[k][0], "txt": CAUSE[k][1]} for k, n in sorted(causes.items(), key=lambda x: -x[1])],
            "rules": [{"tag": t, "name": tname(t) if not t.startswith("pair:") else t[5:], "v": v, "by": "aap" if S["userRules"].get(t) else "agent", **{k: S["tags"].get(t, {}).get(k, 0) for k in ("n", "w", "R")}} for t, v in all_rules().items()],
            "tags": [{"tag": t, "name": tname(t), "n": s["n"], "w": s["w"], "avg": round(s["R"] / s["n"], 2), "se": round(stat(s)[1], 2), "rule": rule_of(t)} for t, s in S["tags"].items() if s["n"]],
            "sugg": suggestions(), "cfg": S["cfg"], "cfgLim": CFG_LIM, "live": live.public(), "fcStat": S["fcStat"],
            "report": S["lastReport"], "hourly": S.get("lastHourly"),
            "conn": {"own": now() - CONN["own"] if CONN["own"] else None, "ext": now() - CONN["ext"] if CONN["ext"] else None, "bars": now() - CONN["bars"] if CONN["bars"] else None, "shark": now() - market.SRC_OK["Shark"] if "Shark" in market.SRC_OK else None,
                     "binance": now() - market.SRC_OK["Binance"] if "Binance" in market.SRC_OK else None, "contracts": len(market.CONTRACTS), "tg": bool(S["tg"].get("token"))},
            "update": os.path.exists(os.path.join(DATA, "update_ready.txt")),
        }

def app_chart(pair, tf, bars=500):
    k, src = market.history(pair, tf, min(3000, max(500, bars)))
    b = S["bias"].get(pair) or {}
    with LOCK: tr = [slim(t) for t in S["trades"] if t["pair"] == pair and t["status"] in ("OPEN", "PENDING", "CLOSED") and (t["taken"] or now() - t["t"] < 86400)][-60:]
    ind = None
    if len(k) > 60:
        r = indicator.read(k[:-1]); q = 0; t = lambda i: k[i][0]
        ff, ss = (e + [e[-1] + (k[-1][4] - e[-1]) * 2 / (n + 1)] for e, n in ((r["f"], 9), (r["s"], 21)))
        ind = {"f": ff[q:], "s": ss[q:], "x": [[t(i), d] for i, d in r["cross"] if i >= q], "box": [[t(g["i"]), g["d"]] for g in r["box"] if g["i"] >= q],
               "tri": [[t(g["i"]), g["d"]] for g in r["tri"] if g["i"] >= q], "line": [[t(a), t(z), y, d] for a, z, y, d in r["line"] if z >= q]}
    return {"pair": pair, "tf": tf, "src": src, "step": market.TF[tf][1], "k": [x[:5] for x in k], "ind": ind, "fc": make_fc(pair, tf, k[-500:]) if len(k) > 100 else None,
            "don": swing.PLAN.get(pair) if tf == "240" else swing.PLAN5.get(pair) if tf in ("5", "15") else None, "pdh": (b.get("d") or {}).get("pdh"), "pdl": (b.get("d") or {}).get("pdl"), "trades": tr}

SHAPE = {"trend": 2, "ray": 2, "hline": 1, "vline": 1, "chan": 3, "rect": 2, "fib": 2, "long": 3, "short": 3, "text": 1, "brush": 400}
def set_draw(pair, items):
    """Chart ki marking PC par save hoti hai: app band karke kholo to bhi wahi rahegi."""
    out = []
    for d in items[:300]:
        ty = d.get("type"); p = [{"t": int(float(q["t"])), "v": float(q["v"])} for q in d.get("p", [])[:400]]
        if ty not in SHAPE or not p or (ty != "brush" and len(p) != SHAPE[ty]) or not all(math.isfinite(q["v"]) for q in p): continue
        c = str(d.get("c", ""))
        out.append({"id": str(d.get("id", ""))[:12], "type": ty, "p": p, "c": c if len(c) == 7 and c[0] == "#" and all(z in "0123456789abcdefABCDEF" for z in c[1:]) else "#2f7bff", "w": min(3, max(1, int(d.get("w") or 2))), **({"txt": str(d.get("txt", ""))[:120]} if ty == "text" else {})})
    with LOCK:
        if out: S["draw"][pair] = out
        else: S["draw"].pop(pair, None)
        save()
    return {"n": len(out)}

def set_cfg(d):
    for k, v in d.items():
        if k not in CFG: continue
        if isinstance(CFG[k], bool): S["cfg"][k] = bool(v)
        else:
            v = float(v); lo, hi = CFG_LIM[k]
            if not lo <= v <= hi: raise ValueError(f"{k}: {lo} se {hi} ke beech rakho")
            S["cfg"][k] = int(v) if isinstance(CFG[k], int) else v

def app_post(path, d):
    L = live.L()
    if path == "paper/order": return slim(app_order(d))
    if path == "paper/close": return app_close(d["id"])
    if path == "paper/reset":
        with LOCK:
            if any(t["taken"] and t["status"] in ("OPEN", "PENDING") for t in S["trades"]): raise ValueError("Pehle chalte paper trade band karo")
            amt = float(d.get("start") or 10000)
            if not 100 <= amt <= 1e8: raise ValueError("Balance 100 se 10 crore ke beech rakho")
            S["acct"].update(bal=amt, start=amt, since=now()); S["curve"] = [[now(), amt]]
    elif path == "draw": return set_draw(str(d["pair"])[:24], d["items"])
    elif path == "cfg": set_cfg(d)
    elif path == "rule":
        t, v = d["tag"], d["v"]
        if v not in ("skip", "boost", "off", "auto"): raise ValueError("?")
        S["userRules"].pop(t, None) if v == "auto" else S["userRules"].update({t: v})
    elif path == "sugg":
        x = next((s for s in suggestions() if s["id"] == d["id"]), None)
        if not x: raise ValueError("Ye sujhav ab nahi hai")
        if d.get("ok"):
            if x.get("cfg"): set_cfg(x["cfg"])
            if x.get("rule"): S["userRules"][x["rule"][0]] = x["rule"][1]
            think("learn", "Sujhav lagaya", x["title"], "yes"); S["learnLog"] = (S["learnLog"] + [{"t": now(), "txt": "Aapne maana: " + x["title"]}])[-60:]
        S["done"] = (S["done"] + [{"id": x["id"], "t": now()}])[-60:]
    elif path == "ext": S["extCmd"] = {"id": int(now()), "cmd": "resume" if d.get("on") else "pause"}
    elif path == "update": open(os.path.join(DATA, "update_now.txt"), "w").write("1")
    elif path == "live/connect": return live.connect(d["key"], d["secret"])
    elif path == "live/disconnect": live.disconnect()
    elif path == "live/on":
        if d.get("on") and not live.API["c"]: raise ValueError("Pehle Shark Exchange jodo")
        L["on"] = bool(d.get("on")); live.CACHE["t"] = 0
        think("live", "Asli trade mode", "Chalu. Har order se pehle aapse permission lunga." if L["on"] else "Band.", "info")
    elif path == "live/cfg":
        for k, v in d.items():
            if k == "asset" and v in ("INR", "USDT"): L["asset"] = v; live.CACHE.update(wallet=None, t=0)
            elif k in live.HARD:
                lo, hi = live.HARD[k]
                if not lo <= float(v) <= hi: raise ValueError(f"{k}: {lo} se {hi} ke beech rakho")
                L[k] = float(v) if k in ("riskPct", "dayLossPct") else int(float(v))
    elif path == "live/quote": return live.quote(d["pair"], d["side"], None, float(d["sl"]), float(d["tp"]) if d.get("tp") else None, d.get("riskPct"))
    elif path == "live/manual": return live.manual(d["pair"], d["side"], float(d["sl"]), float(d["tp"]) if d.get("tp") else None, d.get("riskPct"))
    elif path == "live/approve": live.approve(d["id"])
    elif path == "live/reject": live.reject(d["id"])
    elif path == "live/close": live.close(d["id"])
    elif path == "live/stop": live.panic()
    else: raise ValueError("?")
    save(); return {}

# ---------------------------------------------------------------- http
OWN = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
BOOT = secrets.token_hex(8)          # is baar ki pehchaan: isi se pakka hota hai ki port par hum hi hain
UIDIR = os.path.join(HERE, "ui")

class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a):
        pass

    def _send(self, obj, code=200):
        self._raw(json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8", code)

    def _raw(self, b, ctype, code=200, cache="no-store"):
        self.send_response(code)
        self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", cache); self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY"); self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'")
        o = self.headers.get("Origin") or ""
        if o.startswith("chrome-extension://"): self.send_header("Access-Control-Allow-Origin", o)
        self.end_headers(); self.wfile.write(b)

    def _who(self):
        """Koi aur website is program se baat na kar sake: sirf app ki apni window aur Chrome extension."""
        if (self.headers.get("Host") or "") not in OWN: return None
        o = self.headers.get("Origin")
        if o and not o.startswith("chrome-extension://") and o.split("://")[-1] not in OWN: return None
        if self.headers.get("Sec-Fetch-Site") == "cross-site" and not (o or "").startswith("chrome-extension://"): return None
        return "app" if secrets.compare_digest(self.headers.get("X-ST-Token") or "", TOKEN) else "ext"

    def do_GET(self):
        u = urllib.parse.urlparse(self.path); q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
        who = self._who()
        if not who and not (u.path == "/app" and (self.headers.get("Host") or "") in OWN): return self._send({"error": "mana hai"}, 403)
        try:
            if u.path == "/app":
                return self._raw(open(os.path.join(UIDIR, "index.html"), encoding="utf-8").read().replace("%%TOKEN%%", TOKEN).replace("%%V%%", VERSION).encode(), "text/html; charset=utf-8")
            if u.path.startswith("/ui/"):
                f = os.path.realpath(os.path.join(UIDIR, u.path[4:]))
                if not f.startswith(os.path.realpath(UIDIR) + os.sep) or not os.path.isfile(f): return self._send({"error": "?"}, 404)
                return self._raw(open(f, "rb").read(), {"js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "woff2": "font/woff2", "json": "application/manifest+json"}.get(f.rsplit(".", 1)[-1]) or mimetypes.guess_type(f)[0] or "application/octet-stream", cache="max-age=60")
            if u.path == "/ping": return self._send({"ok": True, "version": VERSION, "ui": True, "app": "signal-trader", "boot": BOOT, "backup": True})
            if u.path == "/state": return self._send(summary())
            if u.path == "/text": return self._send({"text": text_cmd(q.get("cmd", ""))})
            if u.path.startswith("/api/"):
                if who != "app": return self._send({"error": "App ki window se kholo"}, 403)
                if u.path == "/api/state": return self._send(app_state())
                if u.path == "/api/chart": return self._send(app_chart(q["pair"], q["tf"] if q.get("tf") in market.TF else "5", int(q.get("bars") or 500)))
                if u.path == "/api/draw": return self._send({"items": S["draw"].get(q["pair"], [])})
                if u.path == "/api/trades":
                    with LOCK: return self._send({"trades": [slim(t) for t in S["trades"] if t["status"] != "GAP"][-400:][::-1]})
            self._send({"error": "?"}, 404)
        except (BrokenPipeError, ConnectionError): pass
        except Exception as e:
            log("GET error: " + traceback.format_exc()); self._send({"error": str(e)}, 500)

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(min(n, 30_000_000)); who = self._who()
        if not who: return self._send({"error": "mana hai"}, 403)
        try:
            ev = json.loads(raw or b"{}")
            if self.path.startswith("/api/"):
                if who != "app": return self._send({"error": "App ki window se kholo"}, 403)
                return self._send({"ok": True, "r": app_post(self.path[5:], ev)})
            typ = ev.get("type"); CONN["ext"] = now()
            if typ == "hello":
                if ev.get("token") and ev.get("chatId"):
                    S["tg"] = {"token": ev["token"], "chatId": str(ev["chatId"])}
                    if S.get("ver") != VERSION:
                        old = S.get("ver"); S["ver"] = VERSION; save()
                        o = S.get("oldAcct")
                        tg(f"🧠 Trader {'update ho gaya ' + str(old) + ' → ' if old else 'chalu: '}v{VERSION}. Desktop par 'Signal Trader' icon se naya app kholo."
                           + (f"\n\n⚠️ Purana paper balance ${o['bal']} sahi nahi tha: usme fees nahi kat-ti thi aur entry asli se behtar maani jati thi. Naya sahi hisaab ${S['acct']['start']} se shuru." if o and not S["sent"].get("v2") else ""))
                        S["sent"]["v2"] = 1; save()
                    if S["sent"].pop("resetMsg", None):
                        save(); tg("🧹 Sab zero kar diya. Paper balance $10,000, trades 0, seekh 0. Purana record PC ke data folder me backup hai.")
            elif typ == "backup":          # extension apna purana record mitane se pehle yahan rakhta hai
                json.dump(ev["data"], open(os.path.join(DATA, f"backup_chrome_{''.join(c for c in str(ev['key']) if c.isalnum())[:20]}_{int(now())}.json"), "w", encoding="utf-8"), ensure_ascii=False)
            elif typ == "ghtoken":
                tok = (ev.get("token") or "").strip()
                open(os.path.join(DATA, "github_token.txt"), "w", encoding="utf-8").write(tok)
                S["sent"].pop("gh", None); threading.Thread(target=lambda: push_github("reports/latest.md", hourly_report()), daemon=True).start()
            elif typ == "bars":
                CONN["bars"] = now(); bs = ev.get("bars") or []
                if len(bs) > 2 and bs[-1][0] - bs[-2][0] == 300: market.add_ext(ev["pair"], bs)
                on_bars(ev["pair"], bs)
            elif typ == "signal":
                # App khud ye pair dekh raha ho to extension wala (chalti candle ka) signal hisaab me nahi: app candle band hone par pakka karke batata hai
                if not (S["cfg"]["own"] and S["cfg"]["tf5"] and now() - SCAN.get((ev["pair"], "5"), {}).get("ok", 0) < 900): on_signal(ev)
            elif typ == "bias": put_bias(ev.get("data") or {})
            self._send({"ok": True})
        except (shark.SharkError, ValueError, KeyError) as e: self._send({"ok": False, "error": str(e) if not isinstance(e, KeyError) else f"{e} chahiye"}, 400)
        except (BrokenPipeError, ConnectionError): pass
        except Exception as e:
            log("POST error: " + traceback.format_exc()); self._send({"ok": False, "error": str(e)}, 500)

class Srv(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"          # Windows par "reuse" ka matlab doosre ka port chheenna hota hai
    daemon_threads = True

def ping(p):
    try: return json.loads(urllib.request.build_opener(urllib.request.ProxyHandler({})).open(f"http://127.0.0.1:{p}/ping", timeout=5).read())
    except Exception: return {}

def port_owner(p):
    """Ye port kis program ke paas hai: (pid, naam). Windows ne khud reserve kiya ho to pid 0."""
    if os.name != "nt": return 0, ""
    try:
        r = lambda *a: subprocess.run(a, capture_output=True, text=True, errors="replace", timeout=15, creationflags=0x08000000).stdout
        pid = next((int(x.split()[-1]) for x in r("netstat", "-ano", "-p", "TCP").splitlines() if f":{p} " in x and "0.0.0.0:0" in x), 0)
        return (pid, r("tasklist", "/FI", f"PID eq {pid}", "/FO", "CSV", "/NH").split(",")[0].strip('" \r\n')) if pid else (0, "Windows ne khud reserve kiya hai")
    except Exception as e: return 0, f"pata nahi ({e})"

def only_one():
    """Do agent ek saath kabhi na chalein (record kharab hota aur message do baar aate). Purana atka ho to use band karo."""
    f, pf = open(os.path.join(DATA, "brain.lock"), "a+"), os.path.join(DATA, "brain.pid")
    for n in range(40):
        try:
            if os.name == "nt":
                import msvcrt; f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl; fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
            open(pf, "w").write(str(os.getpid())); return f
        except OSError:
            if n == 12:          # 3 second me bhi band nahi hua: taala jiske paas hai uska number brain.pid me hai
                try: pid = int(open(pf).read()); log(f"Purana agent (PID {pid}) atka tha, band kar raha hoon"); os.kill(pid, 15)
                except (OSError, ValueError) as e: log(f"Purana agent band nahi hua: {e}")
            time.sleep(.25)
    raise SystemExit("Agent pehle se chal raha hai")

def serve():
    """Pehla khaali port lo, aur khud ko bula kar pakka karo ki wahan hum hi hain."""
    global PORT
    for p in PORTS + ([] if os.environ.get("ST_PORT") else [0]):
        for again in (1, 0):
            try: s = Srv(("127.0.0.1", p), H); break
            except OSError as e:
                s = None; pid, name = port_owner(p); log(f"Port {p} nahi mila: {e}. Kiske paas: {name} {pid or ''}")
                if not (again and pid and ping(p).get("ui") is True): break
                try: os.kill(pid, 15); time.sleep(1)          # hamara hi purana version (bina taale wala)
                except OSError: break
        if not s: continue
        PORT = s.server_address[1]; OWN.clear(); OWN.update({f"127.0.0.1:{PORT}", f"localhost:{PORT}"})
        threading.Thread(target=s.serve_forever, daemon=True).start()
        if ping(PORT).get("boot") == BOOT:
            open(os.path.join(DATA, "port.txt"), "w").write(str(PORT)); return s
        log(f"Port {PORT} par koi aur jawab de raha hai: {port_owner(PORT)[1]}"); s.shutdown(); s.server_close()
    raise SystemExit("Koi port khaali nahi mila")

def main():
    lock = only_one(); serve(); log(f"Signal Trader v{VERSION} chalu (port {PORT})")
    if not S["curve"]: S["curve"] = [[now(), S["acct"]["bal"]]]
    live.init(sys.modules[__name__]); swing.B = sys.modules[__name__]
    for f in (scheduler, feed): threading.Thread(target=f, daemon=True).start()
    while lock: time.sleep(3600)

if __name__ == "__main__":
    main()
