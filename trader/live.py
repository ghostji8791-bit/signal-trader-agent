# -*- coding: utf-8 -*-
"""ASLI TRADE (Shark Exchange). Pakke niyam:
 1. Koi bhi asli order aapke har-trade permission ke bina nahi jata.
 2. Har order ke saath SL zaroori. Order ke baad check hota hai ki SL exchange par laga ya nahi.
 3. Roz ki loss limit, ek saath khule trade ki limit, leverage ki limit. Limit tooti to agle din tak lock.
 4. Jawab na aaye (timeout) to order DOBARA NAHI bheja jata - aapko check karne ko kaha jata hai."""
import os, time, secrets, threading
import shark, vault, market

B = None                 # brain module (init me set hota hai)
API = {"c": None, "err": None}
CACHE = {"wallet": None, "positions": [], "t": 0, "err": None}
MONEY = threading.Lock()                       # ek waqt me ek hi order

DEFAULT = {"on": False, "asset": "INR", "lev": 3, "riskPct": 0.5, "dayLossPct": 2.0, "maxOpen": 2, "needPaper": 30,
           "props": [], "orders": [], "day": None, "lock": None}
HARD = {"lev": (1, 20), "riskPct": (0.1, 2.0), "dayLossPct": (0.5, 5.0), "maxOpen": (1, 5), "needPaper": (30, 200)}

def L(): return B.S["live"]
def keyfile(): return os.path.join(B.DATA, "shark_key.dat")

def init(brain):
    global B
    B = brain
    for k, v in DEFAULT.items(): L().setdefault(k, v if not isinstance(v, list) else list(v))
    k = vault.load(keyfile())
    if k: API["c"] = shark.Shark(k["key"], k["secret"])
    for p in L()["props"]:                     # restart ke beech me jo order ja raha tha uska pata nahi
        if p["status"] == "SENDING": p["status"] = "UNKNOWN"; p["msg"] = "App beech me band hui. Shark app me check karo ki order laga ya nahi."
        elif p["status"] in ("WAIT", "ARMED"): p["status"] = "EXPIRED"; p["msg"] = "App restart hui, isliye radd kiya"

def connect(key, secret):
    c = shark.Shark(key, secret)
    w = c.wallet(L()["asset"])                 # sirf padhne wali call: key sahi hai ya nahi
    vault.save(keyfile(), {"key": key.strip(), "secret": secret.strip()})
    API["c"] = c; CACHE.update(wallet=w, t=time.time(), err=None)
    if not market.CONTRACTS: market.load_contracts()
    return w

def disconnect():
    vault.forget(keyfile()); API["c"] = None; L()["on"] = False
    CACHE.update(wallet=None, positions=[], err=None)

def kind_ok(kind):
    """Naya tareeka (trend + pullback) apna khud ka record banaye, tabhi asli paise ka card."""
    if kind in ("swing", "box1", "day5"): return False          # SL peeche chalane wala asli order abhi nahi bana: sirf paper
    if kind != "trend": return True
    r = [t.get("net", t["R"]) for t in B.S["trades"] if t["taken"] and t["status"] == "CLOSED" and t.get("kind") == "trend"]
    return len(r) >= L()["needPaper"] and sum(r) > 0

def readiness():
    """Asli trade ke liye paper record kaisa hai (fees kaat kar)."""
    ts = [t for t in B.S["trades"] if t["taken"] and t["status"] == "CLOSED" and t.get("src") != "app"]
    rs = [t.get("net", t["R"]) for t in ts]; n, net = len(ts), sum(rs)          # asli paise ka taala hamesha fees gin kar
    win, loss = sum(x for x in rs if x > 0), -sum(x for x in rs if x < 0)
    pf = win / loss if loss else (9.9 if win else 0)
    need = L()["needPaper"]
    ch = [{"k": f"{need} paper trade poore", "v": f"{n}/{need}", "ok": n >= need, "p": min(1, n / need)},
          {"k": "Fees kaat kar profit", "v": f"{net:+.1f}R", "ok": n > 0 and net > 0, "p": 1 if net > 0 and n else 0},
          {"k": "Jeet ka paisa haar se 1.15 guna", "v": f"{pf:.2f}x", "ok": pf >= 1.15, "p": min(1, pf / 1.15)}]
    return {"ok": all(c["ok"] for c in ch), "checks": ch}

def refresh(force=False):
    c = API["c"]
    if not c or (not force and time.time() - CACHE["t"] < 12): return
    CACHE["t"] = time.time()
    try:
        CACHE["wallet"] = c.wallet(L()["asset"]); CACHE["positions"] = c.positions(); CACHE["err"] = None
    except shark.SharkError as e:
        CACHE["err"] = str(e); return
    w = CACHE["wallet"]; eq = w["wallet"] + w["upnl"]; d = B.today()
    if not L()["day"] or L()["day"]["d"] != d or L()["day"].get("asset") != w["asset"]:
        L()["day"] = {"d": d, "eq": eq, "asset": w["asset"]}
        if L()["lock"] and L()["lock"].get("d") != d: L()["lock"] = None
    st = L()["day"]["eq"]
    if st > 0 and not L()["lock"] and (st - eq) / st * 100 >= L()["dayLossPct"]:
        L()["lock"] = {"d": d, "why": f"Aaj {(st - eq) / st * 100:.1f}% loss ho gaya (limit {L()['dayLossPct']}%). Kal tak naya asli trade band."}
        for p in L()["props"]:
            if p["status"] in ("WAIT", "ARMED"): p["status"] = "EXPIRED"; p["msg"] = "Din ki loss limit lag gayi"
        B.think("lock", "Din ki loss limit", L()["lock"]["why"], "no"); B.tg("🔒 " + L()["lock"]["why"])

def quote(pair, side, entry, sl, tp, risk_pct=None, basis_from=None):
    """Kitni quantity, kitna margin, SL lagne par kitna paisa jayega. Galat ho to SharkError."""
    c, s = API["c"], market.sym(pair)
    if not c: raise shark.SharkError("Pehle Shark Exchange jodo (Settings)")
    ct = market.CONTRACTS.get(s)
    if not ct: raise shark.SharkError(f"{s} Shark par nahi mila")
    if ct.get("marginAssetsSupported") and L()["asset"] not in ct["marginAssetsSupported"]:
        raise shark.SharkError(f"{s} me {L()['asset']} margin nahi chalta")
    k, src = market.klines(pair, "1", 60, ttl=2, prio=True)
    if not k or src != "Shark": raise shark.SharkError("Shark ka live price nahi mila, isliye order nahi bana sakta")
    px = k[-1][4]
    if time.time() - k[-1][0] > 180: raise shark.SharkError("Shark ka price purana hai")
    ratio = 1.0
    if basis_from:                             # TradingView aur Shark ke price me farak: level ko utna khiskao
        ratio = px / basis_from
        if abs(ratio - 1) > 0.01: raise shark.SharkError(f"TradingView aur Shark ke price me {abs(ratio - 1) * 100:.1f}% farak hai, level bharose layak nahi")
    dg = int(ct.get("pricePrecision") or 2)
    entry, sl, tp = (round(x * ratio, dg) if x else None for x in (entry or px, sl, tp))
    buy = side == "BUY"
    if not sl or (sl >= entry if buy else sl <= entry): raise shark.SharkError("SL galat side par hai")
    if tp and (tp <= entry if buy else tp >= entry): raise shark.SharkError("Target galat side par hai")
    refresh(force=CACHE["wallet"] is None)
    w = CACHE["wallet"]
    if not w: raise shark.SharkError(CACHE["err"] or "Balance nahi mila")
    rate = shark.margin_rate(ct, L()["asset"])
    if not rate: raise shark.SharkError(f"{L()['asset']} ka conversion rate nahi mila")
    rp = min(float(risk_pct or L()["riskPct"]), HARD["riskPct"][1])
    risk_money = w["wallet"] * rp / 100
    fee = B.cost_side(pair) / 100
    per = (abs(entry - sl) + fee * (entry + sl)) * rate          # 1 unit par SL + fees ka nuksaan
    qty = shark.floor_to(risk_money / per, int(ct.get("quantityPrecision") or 0))
    mn, mx, notional = shark.limits(ct)
    lev = min(L()["lev"], int(float(ct.get("maxLeverage") or 1)))
    if mx: qty = min(qty, mx)
    if qty * entry * rate / lev > w["free"] * 0.95: qty = shark.floor_to(w["free"] * 0.95 * lev / (entry * rate), int(ct.get("quantityPrecision") or 0))
    if qty <= 0 or qty < mn or qty * entry < notional:
        need = max(mn, notional / entry) * per
        raise shark.SharkError(f"Balance ke hisaab se size bahut chhota hai. Sabse chhota order me bhi SL par {need:.0f} {L()['asset']} jayega, aapki limit {risk_money:.0f} hai")
    return {"sym": s, "side": side, "entry": entry, "sl": sl, "tp": tp, "qty": qty, "lev": lev, "asset": L()["asset"], "px": px,
            "margin": round(qty * entry * rate / lev, 2), "loss": round(qty * per, 2),
            "gain": round((abs(tp - entry) - fee * (entry + tp)) * qty * rate, 2) if tp else None,
            "fees": round(qty * fee * (entry + sl) * rate, 2), "ratio": ratio}

def guard():
    """Order se theek pehle ki aakhri jaanch."""
    if not L()["on"]: raise shark.SharkError("Asli trade mode band hai")
    refresh(force=True)
    if CACHE["err"]: raise shark.SharkError(CACHE["err"])
    if L()["lock"]: raise shark.SharkError(L()["lock"]["why"])
    if len(CACHE["positions"]) >= L()["maxOpen"]: raise shark.SharkError(f"Pehle se {len(CACHE['positions'])} asli trade khule hain (limit {L()['maxOpen']})")

def propose(tr, last):
    """Agent ka trade -> permission card. Yahan se koi order nahi jata."""
    if not (L()["on"] and API["c"]) or L()["lock"]: return
    r = readiness()
    if not r["ok"]:
        B.think("live", f"{tr['pair']} asli trade", "Paper record abhi pakka nahi, isliye asli trade ka card nahi bana", "wait"); return
    try:
        q = quote(tr["pair"], tr["side"], tr["entry"], tr["sl"], tr["tp"], L()["riskPct"] * min(1, tr["size"]), basis_from=last)
    except shark.SharkError as e:
        B.think("live", f"{tr['pair']} asli trade", str(e), "no"); return
    p = {"id": secrets.token_hex(6), "pair": tr["pair"], "why": tr["why"], "t": time.time(), "exp": time.time() + tr["within"] * tr.get("res", 300),
         "status": "WAIT", "msg": "", "src": "agent", **q}
    L()["props"] = (L()["props"] + [p])[-40:]
    B.tg(f"🔔 ASLI TRADE ki permission chahiye: {p['pair']} {p['side']}\nEntry {p['entry']} · SL {p['sl']} · TP {p['tp']}\nSL laga to {p['loss']} {p['asset']} jayega.\nDesktop app me 'Haan' daba kar rakho. {int((p['exp'] - time.time()) / 60)} minute me khud radd ho jayega.")

def find(pid):
    p = next((x for x in L()["props"] if x["id"] == pid), None)
    if not p: raise shark.SharkError("Ye card ab nahi hai")
    return p

def approve(pid):
    p = find(pid)
    if p["status"] != "WAIT": raise shark.SharkError("Is card par pehle hi faisla ho chuka hai")
    if time.time() > p["exp"]: p["status"] = "EXPIRED"; raise shark.SharkError("Time nikal gaya")
    guard(); p["status"] = "ARMED"; p["msg"] = "Permission mil gayi. Price entry par aate hi order jayega."
    B.save(); watch()

def reject(pid):
    p = find(pid)
    if p["status"] not in ("WAIT", "ARMED"): raise shark.SharkError("Ab radd nahi ho sakta")
    p["status"] = "REJECTED"; p["msg"] = "Aapne mana kiya"; B.save()

def manual(pair, side, sl, tp, risk):
    """Aapka khud ka order: pehle quote dikhta hai, phir isi card ko approve karte ho."""
    guard(); q = quote(pair, side, None, sl, tp, risk)
    p = {"id": secrets.token_hex(6), "pair": pair, "why": "Aapka khud ka trade", "t": time.time(), "exp": time.time() + 90, "status": "WAIT", "msg": "", "src": "manual", **q}
    L()["props"] = (L()["props"] + [p])[-40:]; B.save(); return p

def watch():
    """Permission wale cards: entry aayi to order, time nikla to radd."""
    for p in list(L()["props"]):
        if p["status"] not in ("WAIT", "ARMED"): continue
        if time.time() > p["exp"]:
            p["msg"] = "Entry nahi aayi, time khatam" if p["status"] == "ARMED" else "Time khatam"; p["status"] = "EXPIRED"; B.save(); continue
        if p["status"] != "ARMED": continue
        k, src = market.klines(p["pair"], "1", 60, ttl=2, prio=True)
        if not k or src != "Shark": continue
        px, buy, r = k[-1][4], p["side"] == "BUY", abs(p["entry"] - p["sl"])
        if (px <= p["sl"]) if buy else (px >= p["sl"]):
            p["status"] = "EXPIRED"; p["msg"] = "Entry se pehle hi SL wala level toot gaya"; B.save(); continue
        go = p["src"] == "manual" or (px >= p["entry"] if buy else px <= p["entry"])
        late = (px - p["entry"]) if buy else (p["entry"] - px)
        if go and late > 0.25 * r:
            p["status"] = "EXPIRED"; p["msg"] = "Price entry se door nikal gaya, late entry nahi li"; B.save(); continue
        if go: execute(p)

def execute(p):
    with MONEY:
        if p["status"] != "ARMED": return
        c = API["c"]
        try:
            guard()
            try: c.set_leverage(p["sym"], p["lev"])
            except shark.SharkError as e:
                if str(e.code) not in ("2305", "2306"): raise
            p["status"] = "SENDING"; B.save()
            r = c.market_order(p["sym"], p["side"], p["qty"], p["asset"], p["sl"], p["tp"])
        except shark.SharkError as e:
            sent = p["status"] == "SENDING"
            p["status"] = "UNKNOWN" if (sent and e.unknown) else "FAILED"
            p["msg"] = ("Shark se jawab nahi aaya. Order laga ho sakta hai: Shark app me turant check karo. Main dobara nahi bhejunga." if p["status"] == "UNKNOWN" else str(e))
            B.think("live", f"{p['pair']} order", p["msg"], "no"); B.tg(f"⚠️ {p['pair']} {p['side']}: {p['msg']}"); B.save(); return
        d = r.get("data", r) if isinstance(r, dict) else {}
        p.update(status="PLACED", order=d.get("clientOrderId"), link=d.get("linkId"), placed=time.time(), msg="Order gaya. SL check ho raha hai...", slOk=None)
        L()["orders"] = (L()["orders"] + [{k: p[k] for k in ("id", "pair", "sym", "side", "qty", "entry", "sl", "tp", "lev", "asset", "loss", "placed", "src")}])[-300:]
        B.tg(f"✅ ASLI ORDER gaya: {p['pair']} {p['side']} qty {p['qty']} · SL {p['sl']} · TP {p['tp']}"); B.save()
    threading.Thread(target=verify_sl, args=(p,), daemon=True).start()

def _has_sl(c, p):
    if p.get("link"):
        try:
            for o in c.linked(p["link"]):
                if float(o.get("stopLossPrice") or 0) > 0 or "STOP_LOSS" in str(o.get("subType", "")).upper(): return True
        except shark.SharkError: pass
    opp = "SELL" if p["side"] == "BUY" else "BUY"
    for o in c.open_orders(p["sym"]):
        if o.get("symbol") == p["sym"] and o.get("side") == opp and ("STOP" in str(o.get("type", "")).upper() or "STOP_LOSS" in str(o.get("subType", "")).upper()): return True
    return False

def verify_sl(p, wait=3):
    c = API["c"]
    for i in range(4):
        time.sleep(wait)
        try:
            if _has_sl(c, p):
                p["slOk"] = True; p["msg"] = "Trade chal raha hai. SL exchange par laga hai."; B.save(); refresh(True); return
            pos = next((x for x in c.positions() if x.get("contractPair") == p["sym"]), None)
            if pos and i == 1: c.set_sl(pos["positionId"], abs(float(pos.get("quantity") or p["qty"])), p["sl"])
        except shark.SharkError as e: B.log(f"SL check: {e}")
    p["slOk"] = False; p["msg"] = "KHATRA: SL exchange par nahi dikh raha. Shark app me abhi SL lagao ya trade band karo."
    B.think("live", f"{p['pair']} SL", p["msg"], "no"); B.tg(f"🚨 {p['pair']}: {p['msg']}"); B.save(); refresh(True)

def close(position_id):
    with MONEY:
        c = API["c"]
        pos = next((x for x in c.positions() if x["positionId"] == position_id), None)
        if not pos: raise shark.SharkError("Ye trade ab khula nahi hai")
        c.close_position(pos)
    B.tg(f"⏹ Asli trade band kiya: {pos['contractPair']}"); time.sleep(1); refresh(True)

def panic():
    """Sab roko: naye order radd, pending order cancel, khule trade band, live mode off."""
    L()["on"] = False
    for p in L()["props"]:
        if p["status"] in ("WAIT", "ARMED"): p["status"] = "REJECTED"; p["msg"] = "Sab roko dabaya"
    B.save(); errs = []
    if API["c"]:
        for name, fn in (("trade band", API["c"].close_all), ("order cancel", API["c"].cancel_all)):
            try: fn()
            except shark.SharkError as e: errs.append(f"{name}: {e}")
        time.sleep(1); refresh(True)
    left = len(CACHE["positions"])
    B.tg("🛑 SAB ROKO dabaya. Asli trade mode band." + (f" Dikkat: {'; '.join(errs)}" if errs else ""))
    if errs or left: raise shark.SharkError(f"Poora band nahi hua ({left} trade khule dikh rahe). Shark app me khud band karo. " + "; ".join(errs))

def public():
    return {"connected": bool(API["c"]), "err": CACHE["err"], "wallet": CACHE["wallet"], "positions": CACHE["positions"], "ready": readiness(),
            "props": [p for p in L()["props"] if p["status"] in ("WAIT", "ARMED", "SENDING") or time.time() - p["t"] < 3600][-8:],
            "orders": L()["orders"][-50:], "hard": HARD, **{k: L()[k] for k in ("on", "asset", "lev", "riskPct", "dayLossPct", "maxOpen", "needPaper", "lock", "day")}}
