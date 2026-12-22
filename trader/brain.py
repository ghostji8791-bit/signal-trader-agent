# -*- coding: utf-8 -*-
"""
Signal Trader - day trader ka dimaag (Python, sirf built-in libraries).
Chrome extension (aankh) TradingView se data bhejta hai -> ye faisla karta hai:
  - Trade lena chahiye ya nahi (bias 1D/4H/1H/15m + seekhe hue rules)
  - Paper trading (nakli paise, asli order kabhi nahi)
  - Har result se seekhna, subah ka plan, shaam ki report
Telegram par message bhejta hai. Extension se http://127.0.0.1:8765 par baat.
"""
import json, os, sys, time, threading, urllib.request, urllib.parse, datetime, traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE = os.environ.get("ST_BASE") or os.path.join(os.path.expanduser("~"), "Documents", "SignalTrader")
DATA = os.path.join(BASE, "data")
os.makedirs(DATA, exist_ok=True)
STATE_F = os.path.join(DATA, "state.json")
LOG_F = os.path.join(DATA, "brain.log")
PORT = 8765
VERSION = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "version.txt")).read().strip() \
    if os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "version.txt")) else "dev"

LOCK = threading.RLock()

# ---------------------------------------------------------------- helpers
def now():
    return time.time()

def ist(t=None):
    # PC ka time India ka hai (IST)
    return datetime.datetime.fromtimestamp(t or now())

def log(msg):
    line = f"[{ist().strftime('%d/%m %H:%M:%S')}] {msg}"
    try:
        with open(LOG_F, "a", encoding="utf-8") as f:
            f.write(line + "\n")
        if os.path.getsize(LOG_F) > 2_000_000:
            os.replace(LOG_F, LOG_F + ".old")
    except Exception:
        pass

DEFAULT_STATE = {
    "acct": {"bal": 10000.0, "start": 10000.0, "riskPct": 1.0},
    "trades": [],          # har signal (liya ho ya skip) yahan; skip wale "shadow" hain - sirf seekhne ke liye
    "tags": {},            # tag -> {n, w, R}
    "rules": {             # tag -> "skip" / "boost"   (shuru ke rules, pichhli research se)
        "bias:counter": "skip",
        "rej:big": "skip",
        "time:night": "skip",
    },
    "learnLog": [],        # seekh me kya badla
    "bias": {},            # pair -> bias (extension se)
    "lastPrice": {},
    "tg": {"token": None, "chatId": None},
    "sent": {},            # din ke messages (plan/report) dobara na jaye
    "lastReport": None,
}

def load():
    try:
        with open(STATE_F, encoding="utf-8") as f:
            s = json.load(f)
        for k, v in DEFAULT_STATE.items():
            s.setdefault(k, json.loads(json.dumps(v)))
        return s
    except Exception:
        return json.loads(json.dumps(DEFAULT_STATE))

S = load()

def save():
    with LOCK:
        tmp = STATE_F + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(S, f, ensure_ascii=False)
        os.replace(tmp, STATE_F)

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
}
def tname(t):
    return TAG_NAME.get(t, t.split(":", 1)[-1])

def decide(sig):
    tags, b = tags_for(sig)
    reasons = []
    skip = [t for t in tags if S["rules"].get(t) == "skip"]
    if skip:
        return False, 0, tags, b, "SKIP: " + ", ".join(tname(t) for t in skip)
    size = 1.0
    if "bias:mixed" in tags or "bias:none" in tags:
        size = 0.5; reasons.append("trend saaf nahi, aadha size")
    if "m15:against" in tags:
        size = min(size, 0.5); reasons.append("15m abhi ulta hai, aadha size")
    boosts = [t for t in tags if S["rules"].get(t) == "boost"]
    if boosts and size >= 1:
        size = 1.5; reasons.append("achha record: " + ", ".join(tname(t) for t in boosts))
    if "bias:aligned" in tags:
        reasons.insert(0, "1D/4H/1H ka trend saath hai")
    return True, size, tags, b, "; ".join(reasons) or "theek setup"

def on_signal(sig):
    key = f"{sig['pair']}|{sig['side']}|{sig['t']}"
    with LOCK:
        if any(t["key"] == key for t in S["trades"]):
            return
        take, size, tags, b, why = decide(sig)
        risk = abs(sig["entry"] - sig["sl"])
        if risk <= 0:
            return
        riskAmt = round(S["acct"]["bal"] * S["acct"]["riskPct"] / 100 * size, 2) if take else 0
        tr = {"key": key, "pair": sig["pair"], "side": sig["side"], "t": sig["t"], "entry": sig["entry"], "sl0": sig["sl"],
              "sl": sig["sl"], "tp": sig["tp"], "risk": risk, "rr": sig.get("rr", 2), "within": sig.get("within", 3),
              "taken": take, "size": size, "riskAmt": riskAmt, "tags": tags, "why": why, "status": "PENDING",
              "barsSeen": 0, "lastT": sig["t"], "R": None, "pnl": 0, "opened": None, "closed": None, "be": False}
        S["trades"].append(tr)
        save()
    bl = ""
    if b:
        bl = f"\nBias: {b['final']} | 1D: {b['d']['txt']} | 4H {ARROW(b['h4']['dir'])} 1H {ARROW(b['h1']['dir'])} 15m {ARROW(b['m15']['dir'])}"
    if take:
        msg = (f"🧠 TRADER KI RAAY: {sig['pair']} {sig['side']} → ✅ LO ({'pura' if size == 1 else 'aadha' if size < 1 else '1.5x'} size)\n"
               f"Kyun: {why}{bl}\n📒 Paper trade: risk ${riskAmt} · entry {sig['entry']} · SL {sig['sl']} · TP {sig['tp']}")
    else:
        msg = f"🧠 TRADER KI RAAY: {sig['pair']} {sig['side']} → ⛔ MAT LO\n{why}{bl}\n(Main chupchap dekhunga ki skip karna sahi tha ya nahi.)"
    log(msg.replace("\n", " | "))
    tg(msg)

def on_bars(pair, bars):
    """bars: [[t,o,h,l,c], ...] chart ke timeframe ke. Pending/open trades aage badhao."""
    events = []
    with LOCK:
        if bars:
            S["lastPrice"][pair] = bars[-1][4]
        for tr in S["trades"]:
            if tr["pair"] != pair or tr["status"] in ("CLOSED", "NOENTRY"):
                continue
            buy = tr["side"] == "BUY"
            for (t, o, h, l, c) in bars:
                if t <= tr["lastT"]:
                    continue
                # sirf band candles (aakhri candle chal rahi hai)
                if t == bars[-1][0]:
                    break
                tr["lastT"] = t
                if tr["status"] == "PENDING":
                    tr["barsSeen"] += 1
                    hit = h >= tr["entry"] if buy else l <= tr["entry"]
                    if hit:
                        tr["status"] = "OPEN"; tr["opened"] = t
                        if tr["taken"]:
                            events.append(f"📒 PAPER: {pair} {tr['side']} entry ho gayi @ {tr['entry']}")
                    elif tr["barsSeen"] >= tr["within"]:
                        tr["status"] = "NOENTRY"; tr["closed"] = t
                        continue
                    else:
                        continue
                # OPEN: pehle SL (safe maan kar), phir TP, phir trailing
                slHit = l <= tr["sl"] if buy else h >= tr["sl"]
                tpHit = h >= tr["tp"] if buy else l <= tr["tp"]
                if slHit:
                    R = ((tr["sl"] - tr["entry"]) if buy else (tr["entry"] - tr["sl"])) / tr["risk"]
                    close_trade(tr, t, round(R, 2), "BE" if tr["be"] and abs(R) < 0.05 else "SL", events); break
                if tpHit:
                    close_trade(tr, t, float(tr["rr"]), "TP", events); break
                oneR = tr["entry"] + tr["risk"] if buy else tr["entry"] - tr["risk"]
                if not tr["be"] and (h >= oneR if buy else l <= oneR):
                    tr["be"] = True; tr["sl"] = tr["entry"]
                    if tr["taken"]:
                        events.append(f"📒 PAPER: {pair} {tr['side']} 1:1 pahuncha, SL cost-to-cost kiya")
                if t - tr["t"] > 8 * 3600:
                    R = ((c - tr["entry"]) if buy else (tr["entry"] - c)) / tr["risk"]
                    close_trade(tr, t, round(R, 2), "TIME", events); break
        save()
    for e in events:
        tg(e)

def close_trade(tr, t, R, why, events):
    tr["status"] = "CLOSED"; tr["closed"] = t; tr["R"] = R; tr["exit"] = why
    if tr["taken"]:
        tr["pnl"] = round(R * tr["riskAmt"], 2)
        S["acct"]["bal"] = round(S["acct"]["bal"] + tr["pnl"], 2)
        icon = {"TP": "🎯", "SL": "🛑", "BE": "🟰", "TIME": "⏰"}.get(why, "•")
        events.append(f"{icon} PAPER: {tr['pair']} {tr['side']} {why} → {R:+}R ({tr['pnl']:+} $) · Balance ${S['acct']['bal']}")
    for tag in tr["tags"]:
        s = S["tags"].setdefault(tag, {"n": 0, "w": 0, "R": 0.0})
        s["n"] += 1; s["w"] += 1 if R > 0 else 0; s["R"] = round(s["R"] + R, 2)
    learn()

def learn(minN=10):
    """Har tag ka record dekh kar rule badlo. Skip wale trades bhi gine jaate hain (shadow), isliye galat skip bhi pakda jata hai."""
    for tag, s in S["tags"].items():
        if s["n"] < minN or tag.startswith("side:"):
            continue
        avg = s["R"] / s["n"]
        old = S["rules"].get(tag)
        new = old
        if avg <= -0.25:
            new = "skip"
        elif avg >= 0.4:
            new = "boost"
        elif old == "skip" and avg > 0.1:
            new = None
        elif old == "boost" and avg < 0.15:
            new = None
        if new != old:
            if new:
                S["rules"][tag] = new
            else:
                S["rules"].pop(tag, None)
            txt = {"skip": f"Ab '{tname(tag)}' wale trade NAHI lunga ({s['n']} trade, avg {avg:+.2f}R)",
                   "boost": f"'{tname(tag)}' wale trade achhe chal rahe, inme size badhaunga ({s['n']} trade, avg {avg:+.2f}R)",
                   None: f"'{tname(tag)}' ka rule hata diya, ab normal ({s['n']} trade, avg {avg:+.2f}R)"}[new]
            S["learnLog"].append({"t": now(), "txt": txt})
            S["learnLog"] = S["learnLog"][-60:]
            log("SEEKH: " + txt)

# ---------------------------------------------------------------- reports
def day_trades(day):
    return [t for t in S["trades"] if t.get("closed") and ist(t["closed"]).date() == day]

def morning_plan():
    if not S["bias"]:
        return None
    lines = ["🌅 AAJ KA PLAN (day trader)"]
    for p, b in S["bias"].items():
        side = "sirf BUY dekho" if b["final"].startswith("BUY") else "sirf SELL dekho" if b["final"].startswith("SELL") else "abhi ruko, range hai"
        lines.append(f"• {p}: {side} | 1D: {b['d']['txt']} | PDH {round(b['d']['pdh'], 2)} / PDL {round(b['d']['pdl'], 2)}")
    rules = [f"{tname(k)} → {'mat lo' if v == 'skip' else 'size badhao'}" for k, v in S["rules"].items()]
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
           f"Aaj ka P&L: {pnl:+} $ ({sum(t['R'] for t in taken):+.1f}R) · Balance ${S['acct']['bal']} (shuru ${S['acct']['start']})"]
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
    out.append("\nKaro: bade trend (1D/4H/1H) ke saath trade. Mat karo: trend ke ulta, raat 2:30-5:30, badi ulti wick wali candle.")
    out.append("(Ye paper trading hai - nakli paise. Asli trade aapka faisla.)")
    return "\n".join(out)

def hourly_report():
    t1 = now(); t0 = t1 - 3600
    with LOCK:
        sig = [t for t in S["trades"] if t0 <= t["t"] < t1 + 60]
        closed = [t for t in S["trades"] if t.get("closed") and t0 <= t["closed"] <= t1 and t["status"] == "CLOSED"]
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
        url = f"https://api.github.com/repos/ghostji8791-bit/signal-trader-agent/contents/{path}?ref=reports"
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
        return True
    except Exception as e:
        log(f"GitHub report error: {e}")
        return False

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
            if d.hour == 21 and S["sent"].get("report") != day:
                txt = evening_report()
                S["lastReport"] = {"t": now(), "text": txt}
                push_github("reports/evening.md", txt)
                if tg(txt):
                    S["sent"]["report"] = day
                save()
            # 20 din se purane trades hatao
            cut = now() - 20 * 86400
            with LOCK:
                S["trades"] = [t for t in S["trades"] if t["t"] > cut]
        except Exception:
            log("scheduler: " + traceback.format_exc())
        time.sleep(30)

def summary():
    with LOCK:
        today = ist().date()
        ts = [t for t in day_trades(today) if t["taken"] and t["status"] == "CLOSED"]
        open_ = [{"pair": t["pair"], "side": t["side"], "status": t["status"], "entry": t["entry"], "sl": t["sl"], "tp": t["tp"],
                  "be": t["be"], "size": t["size"]} for t in S["trades"] if t["taken"] and t["status"] in ("PENDING", "OPEN")]
        return {"version": VERSION, "bal": S["acct"]["bal"], "start": S["acct"]["start"],
                "todayR": round(sum(t["R"] for t in ts), 2), "todayPnl": round(sum(t["pnl"] for t in ts), 2),
                "todayN": len(ts), "todayW": sum(1 for t in ts if t["R"] > 0), "open": open_,
                "rules": {tname(k): v for k, v in S["rules"].items()},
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
        r = [f"• {tname(k)} → {'MAT LO' if v == 'skip' else 'size badhao'}" for k, v in S["rules"].items()]
        st = sorted(S["tags"].items(), key=lambda kv: -kv[1]["n"])[:12]
        o = ["🧠 TRADER KE RULES:"] + (r or ["(koi nahi)"]) + ["\n📊 Record (tag: trade, win, avg R):"]
        o += [f"• {tname(k)}: {v['n']}, {v['w']} win, {v['R'] / v['n']:+.2f}R" for k, v in st if v["n"]]
        return "\n".join(o)
    if cmd == "report":
        return evening_report()
    if cmd == "plan":
        return morning_plan() or "Bias abhi nahi aaya."
    return "Commands: /paper /trader /plan /treport"

# ---------------------------------------------------------------- http
class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, obj, code=200):
        b = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        if u.path == "/state":
            return self._send(summary())
        if u.path == "/text":
            return self._send({"text": text_cmd((q.get("cmd") or [""])[0])})
        if u.path == "/ping":
            return self._send({"ok": True, "version": VERSION})
        self._send({"error": "?"}, 404)

    def do_POST(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
            ev = json.loads(self.rfile.read(n) or b"{}")
            typ = ev.get("type")
            if typ == "hello":
                if ev.get("token") and ev.get("chatId"):
                    S["tg"] = {"token": ev["token"], "chatId": str(ev["chatId"])}
                    if S.get("ver") != VERSION:
                        old = S.get("ver"); S["ver"] = VERSION; save()
                        tg(f"🧠 Trader brain {'update ho gaya ' + str(old) + ' → ' if old else 'chalu: '}v{VERSION}. Paper balance ${S['acct']['bal']}. Commands: /paper /trader /plan /treport")
            elif typ == "ghtoken":
                tok = (ev.get("token") or "").strip()
                open(os.path.join(DATA, "github_token.txt"), "w", encoding="utf-8").write(tok)
                txt = hourly_report()
                ok = push_github("reports/latest.md", txt)
                tg("✅ GitHub token save ho gaya. Ab har ghante report Claude chat me bhi jayegi." if ok
                   else "⚠️ Token save hua, lekin GitHub par report nahi gayi. Token me 'Contents: Read and write' permission aur repo signal-trader-agent select hai, check karo.")
            elif typ == "bars":
                on_bars(ev["pair"], ev.get("bars") or [])
            elif typ == "signal":
                on_signal(ev)
            elif typ == "bias":
                with LOCK:
                    S["bias"].update(ev.get("data") or {})
                save()
            self._send({"ok": True})
        except Exception as e:
            log("POST error: " + traceback.format_exc())
            self._send({"ok": False, "error": str(e)}, 500)

def main():
    log(f"Signal Trader brain v{VERSION} chalu (port {PORT})")
    threading.Thread(target=scheduler, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()

if __name__ == "__main__":
    main()
