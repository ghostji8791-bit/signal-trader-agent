# -*- coding: utf-8 -*-
"""Shark Exchange API (docs.sharkexchange.in ke hisaab se). Sirf built-in libraries.
GET  -> query string sign hoti hai;  POST/PATCH/DELETE -> JSON body sign hoti hai (HMAC-SHA256, hex)."""
import os, json, time, hmac, hashlib, threading, urllib.request, urllib.parse, urllib.error
from decimal import Decimal, ROUND_DOWN

BASE = os.environ.get("ST_SHARK_BASE", "https://api.sharkexchange.in")

class SharkError(Exception):
    """unknown=True: pata nahi order gaya ya nahi (timeout). Aise me KABHI dobara mat bhejo."""
    def __init__(self, msg, code=None, unknown=False):
        super().__init__(msg); self.code = code; self.unknown = unknown

class Limiter:
    """Shark ki limit 60/minute hai, hum 45 par ruk jate hain."""
    def __init__(self, per_min=45):
        self.n, self.hits, self.lock = per_min, [], threading.Lock()
    def ok(self, reserve=0):
        with self.lock:
            t = time.time(); self.hits = [h for h in self.hits if t - h < 60]
            if len(self.hits) >= self.n - reserve:
                return False
            self.hits.append(t); return True

LIMIT = Limiter()

def _http(method, path, body=None, headers=None, timeout=12, money=False):
    req = urllib.request.Request(BASE + path, data=body, method=method,
                                 headers={"Content-Type": "application/json", "Accept": "application/json", "User-Agent": "SignalTrader/2", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
        return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        txt = e.read().decode("utf-8", "replace")[:400]
        try:
            j = json.loads(txt); er = j.get("error") if isinstance(j.get("error"), dict) else j
            msg, code = er.get("message") or er.get("msg") or txt, er.get("errorCode") or er.get("code") or e.code
            if isinstance(msg, list): msg = "; ".join(map(str, msg))
        except Exception:
            msg, code = txt or str(e), e.code
        raise SharkError(f"Shark: {msg}", code, unknown=money and e.code >= 500)
    except Exception as e:
        raise SharkError(f"Shark se jawab nahi mila ({type(e).__name__})", None, unknown=money)

# ---------------------------------------------------------------- public
def klines(pair, interval, limit=500, end=None, prio=False):
    if not LIMIT.ok(reserve=5 if prio else 20):      # asli trade ke liye jagah bacha kar rakho
        raise SharkError("limit")
    body = {"pair": pair, "interval": interval, "limit": limit}
    if end: body["endTime"] = int(end)
    j = _http("POST", "/v1/market/klines?priceType=LAST_PRICE", json.dumps(body).encode())
    j = j.get("data", j) if isinstance(j, dict) else j
    return sorted([int(int(k["startTime"]) / 1000), float(k["open"]), float(k["high"]), float(k["low"]), float(k["close"]), float(k.get("volume") or 0)] for k in j)

def exchange_info():
    LIMIT.ok()
    j = _http("GET", "/v1/exchange/exchangeInfo")
    out = {}
    def walk(x):
        if isinstance(x, dict):
            if isinstance(x.get("contracts"), list):
                for c in x["contracts"]:
                    out[c.get("name") or c.get("contractName")] = c
            for k, v in x.items():
                if k != "contracts": walk(v)
        elif isinstance(x, list):
            for v in x: walk(v)
    walk(j)
    return out

# ---------------------------------------------------------------- account
class Shark:
    def __init__(self, key, secret):
        self.key, self.secret = key.strip(), secret.strip()

    def _sign(self, s):
        return hmac.new(self.secret.encode(), s.encode(), hashlib.sha256).hexdigest()

    def get(self, path, params=None):
        q = urllib.parse.urlencode({**(params or {}), "timestamp": str(int(time.time() * 1000))})
        LIMIT.ok()
        return _http("GET", f"{path}?{q}", None, {"api-key": self.key, "signature": self._sign(q)})

    def send(self, method, path, params, money=False):
        body = json.dumps({"timestamp": str(int(time.time() * 1000)), **params}, separators=(",", ":"))
        LIMIT.ok()
        return _http(method, path, body.encode(), {"api-key": self.key, "signature": self._sign(body)}, timeout=20, money=money)

    def wallet(self, asset):
        j = self.get("/v1/wallet/futures-wallet/details", {"marginAsset": asset})
        j = j.get("data", j) if isinstance(j, dict) else j
        if isinstance(j, list):
            j = next((x for x in j if x.get("marginAsset") == asset), j[0] if j else {})
        f = lambda *ks: next((float(j[k]) for k in ks if j.get(k) not in (None, "")), 0.0)
        return {"asset": j.get("marginAsset") or asset, "wallet": f("walletBalance", "inrBalance"), "free": f("withdrawableBalance", "maxWithdrawableBalance"),
                "locked": f("lockedBalance"), "upnl": f("unrealisedPnlCross") + f("unrealisedPnlIsolated")}

    def _list(self, j):
        j = j.get("data", j) if isinstance(j, dict) else j
        return j if isinstance(j, list) else [j] if j else []

    def positions(self):
        return [p for p in self._list(self.get("/v1/positions/OPEN")) if p.get("positionId")]

    def open_orders(self, symbol=None):
        return self._list(self.get("/v1/order/open-orders", {"symbol": symbol} if symbol else {}))

    def linked(self, link_id):
        return self._list(self.get("/v1/order/linked-orders/" + urllib.parse.quote(str(link_id), safe="")))

    def set_leverage(self, contract, lev):
        return self.send("POST", "/v1/exchange/update/leverage", {"leverage": int(lev), "contractName": contract})

    def market_order(self, symbol, side, qty, asset, sl, tp):
        p = {"placeType": "ORDER_FORM", "quantity": qty, "side": side, "symbol": symbol, "type": "MARKET", "reduceOnly": False,
             "marginAsset": asset, "deviceType": "WEB", "userCategory": "EXTERNAL", "stopLossPrice": sl}
        if tp: p["takeProfitPrice"] = tp
        return self.send("POST", "/v1/order/place-order", p, money=True)

    def close_position(self, pos):
        side = "SELL" if str(pos.get("positionType")).upper() in ("LONG", "BUY") else "BUY"
        return self.send("POST", "/v1/order/place-order", {
            "placeType": "POSITION", "positionId": pos["positionId"], "quantity": abs(float(pos.get("quantity") or pos.get("positionAmount"))), "side": side,
            "symbol": pos["contractPair"], "type": "MARKET", "reduceOnly": True, "marginAsset": pos.get("marginAsset") or "INR",
            "deviceType": "WEB", "userCategory": "EXTERNAL"}, money=True)

    def set_sl(self, position_id, qty, sl):
        return self.send("POST", "/v2/order/split-tp-sl", {"positionId": position_id, "splitTakeProfitOrders": [], "splitStopLossOrders": [{"quantity": qty, "price": sl}]}, money=True)

    def cancel_all(self):
        return self.send("DELETE", "/v1/order/cancel-all-orders", {}, money=True)

    def close_all(self):
        return self.send("DELETE", "/v1/positions/close-all-positions", {}, money=True)

# ---------------------------------------------------------------- contract helpers
def fee_pct(c):
    """takerFee ko % me badlo (0.0005 -> 0.05%, '0.05' -> 0.05%)."""
    try:
        v = float(c.get("takerFee"))
        return v * 100 if v < 0.005 else v
    except Exception:
        return None

def floor_to(x, digits):
    q = Decimal(1).scaleb(-int(digits))
    return float(Decimal(str(x)).quantize(q, rounding=ROUND_DOWN))

def limits(c):
    mn, mx, notional = 0.0, None, 0.0
    for f in c.get("filters") or []:
        t = f.get("filterType")
        if t == "MARKET_QTY_SIZE":
            mn = max(mn, float(f.get("minQty") or 0)); mx = float(f["maxQty"]) if f.get("maxQty") else mx
        elif t == "MIN_NOTIONAL":
            notional = float(f.get("notional") or 0)
    return mn, mx, notional

def margin_rate(c, asset):
    """1 quote-asset (USDT) = kitne margin-asset (INR)?"""
    quote = c.get("quoteAsset") or "USDT"
    if quote == asset: return 1.0
    r = c.get("conversionRates") or {}
    if isinstance(r, list):
        r = {k: v for d in r if isinstance(d, dict) for k, v in d.items()}
    for k in (f"{asset}_MARGIN_{quote}", f"{quote}_MARGIN_{asset}", f"{quote}_{asset}", quote):
        try:
            v = float(r[k])
            if v > 0: return v
        except Exception:
            pass
    return None
