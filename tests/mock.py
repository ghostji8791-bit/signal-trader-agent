import json,hmac,hashlib,random,time,threading,urllib.parse
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
SEC="sekret"; random.seed(3)
PX={"XAUUSDT":3604,"BTCUSDT":48600,"ETHUSDT":2210,"SOLUSDT":57.6,"XRPUSDT":1.31,"BNBUSDT":702,"METAUSDT":642,"GOOGLUSDT":318,"CLUSDT":61.4}
IV={"1m":60,"5m":300,"15m":900,"1h":3600,"4h":14400,"1d":86400}
ST={"pos":[],"orders":[],"log":[],"mode":"ok","bal":50000.0,"n":0}
C={}
def kl(s,iv,n):
    st=IV[iv]; now=int(time.time())//st*st; key=(s,iv); 
    if key not in C:
        r=random.Random(s+iv); p=PX[s]; v=.00055*(st/300)**.5; o=[]; m=0
        for i in range(1500):
            m=.9*m+r.gauss(0,.35); c=p*(1+v*(m*.35+r.gauss(0,1))); o.append([p,max(p,c)*(1+abs(r.gauss(0,v*.5))),min(p,c)*(1-abs(r.gauss(0,v*.5))),c]); p=c
        f=PX[s]/p; C[key]=(now,[[x*f for x in b] for b in o])
    t0,b=C[key]
    if key==(s,"1m") and s in ST.get("force",{}): b[-1][3]=ST["force"][s]
    else: b[-1][3]*=1+random.gauss(0,.00012); 
    b[-1][1]=max(b[-1][1],b[-1][3]); b[-1][2]=min(b[-1][2],b[-1][3])
    return [{"startTime":str((now-(len(b)-1-i)*st)*1000),"open":str(x[0]),"high":str(x[1]),"low":str(x[2]),"close":str(x[3]),"endTime":"0","volume":"5"} for i,x in enumerate(b)][-n:]
class H(BaseHTTPRequestHandler):
    def log_message(s,*a):pass
    def r(s,o,c=200):
        b=json.dumps(o).encode(); s.send_response(c); s.send_header("Content-Length",str(len(b))); s.end_headers(); s.wfile.write(b)
    def sig(s,m): return s.headers.get("api-key")=="k" and s.headers.get("signature")==hmac.new(SEC.encode(),m.encode(),hashlib.sha256).hexdigest()
    def do_GET(s):
        u=urllib.parse.urlparse(s.path); p=u.path
        if p.endswith("exchangeInfo"): return s.r({"data":{"contracts":[{"name":k,"contractName":k,"quoteAsset":"USDT","takerFee":"0.0005","makerFee":"0.0002","maxLeverage":"50","pricePrecision":2 if v>5 else 4,"quantityPrecision":3,"marginAssetsSupported":["INR","USDT"],"conversionRates":{"INR_MARGIN_USDT":88,"INR_MARGIN_INR":1},"filters":[{"filterType":"MARKET_QTY_SIZE","minQty":"0.001","maxQty":"100000"},{"filterType":"MIN_NOTIONAL","notional":"5"}]} for k,v in PX.items()]}})
        if not s.sig(u.query): return s.r({"message":"Invalid signature"},401)
        if "wallet" in p: return s.r({"walletBalance":str(ST["bal"]),"withdrawableBalance":str(ST["bal"]*.95),"unrealisedPnlCross":"0","unrealisedPnlIsolated":"0","lockedBalance":"0","marginAsset":"INR"})
        if "positions" in p: return s.r(ST["pos"])
        if "open-orders" in p: return s.r(ST["orders"])
        if "linked" in p: return s.r([])
        s.r({},404)
    def body(s):
        raw=s.rfile.read(int(s.headers.get("Content-Length") or 0)).decode(); return raw,json.loads(raw or "{}")
    def do_POST(s):
        raw,b=s.body(); p=s.path
        if p.startswith("/v1/market/klines"): return s.r([x for x in kl(b["pair"],b["interval"],1500) if int(x["startTime"])<=int(b.get("endTime") or 9e15)][-b["limit"]:])
        if not s.sig(raw): return s.r({"message":"Invalid signature"},401)
        ST["log"].append((p,b))
        if "leverage" in p: return s.r({"updatedLeverage":b["leverage"]})
        if "place-order" in p:
            if ST["mode"]=="timeout": time.sleep(25)
            if ST["mode"]=="reject": return s.r({"message":"Insufficient margin","code":3001},400)
            if b["placeType"]=="POSITION": ST["pos"]=[x for x in ST["pos"] if x["positionId"]!=b["positionId"]]; ST["orders"]=[]; return s.r({"clientOrderId":"c"})
            ST["n"]+=1; ST["pos"].append({"positionId":f"p{ST['n']}","contractPair":b["symbol"],"positionType":"LONG" if b["side"]=="BUY" else "SHORT","quantity":b["quantity"],"entryPrice":PX[b["symbol"]],"leverage":3,"marginAsset":"INR","liquidationPrice":1,"margin":100})
            if ST["mode"]!="nosl": ST["orders"].append({"symbol":b["symbol"],"side":"SELL" if b["side"]=="BUY" else "BUY","type":"STOP_MARKET","subType":"STOP_LOSS"})
            return s.r({"clientOrderId":f"o{ST['n']}","linkId":f"l{ST['n']}"})
        if "split-tp-sl" in p: return s.r({"acceptedOrderCount":0})
        s.r({},404)
    def do_DELETE(s):
        raw,b=s.body()
        if not s.sig(raw): return s.r({"message":"Invalid signature"},401)
        ST["log"].append((s.path,b))
        if "close-all" in s.path: ST["pos"]=[]
        else: ST["orders"]=[]
        s.r({"success":True,"data":[]})
def start(port=9911): threading.Thread(target=ThreadingHTTPServer(("127.0.0.1",port),H).serve_forever,daemon=True).start()
if __name__=="__main__": start(); time.sleep(1e9)
