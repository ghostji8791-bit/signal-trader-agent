# Nakli Shark server par poora test: koi asli order ya asli key nahi.
import os,sys,time,json,shutil,urllib.request as U,threading
import tempfile; HERE=os.path.dirname(os.path.abspath(__file__)); BB=tempfile.mkdtemp(); FAILS=[]
os.environ.update(ST_BASE=BB,ST_PORT="8799",ST_SHARK_BASE="http://127.0.0.1:9911")
os.makedirs(os.path.join(BB,"data")); json.dump({"acct":{"bal":15025,"start":10000},"trades":[{"taken":True,"status":"CLOSED"}],"tg":{"token":None},"bias":{}},open(os.path.join(BB,"data","state.json"),"w"))
sys.path[:0]=[HERE,os.path.join(HERE,"..","trader")]
import mock; mock.start(); import brain as B, live, shark, market, swing; shark.LIMIT.n=9999
msgs=[]; B.tg=lambda m:msgs.append(m) or True; B.S["cfg"].update(own=False,trendOnly=False,swing=False,box1=False,day5=False,fees=True); B.S["rules"].pop("tf:5",0); B.S["rules"].pop("tf:15",0)
assert B.S["acct"]["bal"]==10000 and B.S["oldAcct"]["bal"]==15025 and os.path.exists(os.path.join(BB,"data","state_purana_v1.json"))
threading.Thread(target=B.main,daemon=True).start(); time.sleep(1.5)
def req(p,b=None,h={},tok=True,m=None):
    r=U.Request("http://127.0.0.1:8799"+p,json.dumps(b).encode() if b is not None else None,{**({"X-ST-Token":B.TOKEN} if tok else {}),**h},method=m)
    try: x=U.urlopen(r); return x.status,json.loads(x.read())
    except U.HTTPError as e: return e.code,json.loads(e.read())
def wait(f,s=10):
    t=time.time()
    while time.time()-t<s and not f(): time.sleep(.05)
    return f()
def ok(n,c):
    print("OK " if c else "FAIL",n.encode("ascii","ignore").decode())
    if not c: FAILS.append(n)
# --- suraksha
ok("bina token api band",req("/api/state",tok=False)[0]==403)
ok("doosri website ka POST band",req("/ev",{"type":"hello"},{"Origin":"https://evil.com"},False)[0]==403)
ok("doosra Host band (DNS rebinding)",req("/api/state",h={"Host":"evil.com:8799"})[0]==403)
ok("extension chalta hai",req("/ev",{"type":"hello"},{"Origin":"chrome-extension://abc"},False)[0]==200)
ok("extension token bina live nahi",req("/api/live/on",{"on":True},{"Origin":"chrome-extension://abc"},False)[0]==403)
ok("path traversal band",req("/ui/../brain.py",tok=False)[0]==404)
# --- jodna
ok("galat key",req("/api/live/connect",{"key":"k","secret":"x"})[0]==400 and not live.API["c"])
s,j=req("/api/live/connect",{"key":"k","secret":"sekret"}); ok("sahi key "+str(j),s==200)
ok("key state/log me nahi","sekret" not in open(B.STATE_F,encoding="utf-8").read()+json.dumps(req("/api/state")[1]))
# --- quote
px=market.klines("XAUUSD","1",60)[0][-1][4]
q=req("/api/live/quote",{"pair":"XAUUSD","side":"BUY","sl":px-20,"tp":px+40})[1]["r"]; print(q)
ok("SL risk ~0.5% = 250 INR",240<=q["loss"]<=250.01)
ok("bina SL order nahi",req("/api/live/quote",{"pair":"XAUUSD","side":"BUY","sl":px+20,"tp":px+40})[0]==400)
ok("mode band to manual nahi",req("/api/live/manual",{"pair":"XAUUSD","side":"BUY","sl":px-20,"tp":px+40})[0]==400)
req("/api/live/on",{"on":True})
m=req("/api/live/manual",{"pair":"XAUUSD","side":"BUY","sl":px-20,"tp":px+40})[1]["r"]
placed=lambda:[b for p,b in mock.ST["log"] if "place-order" in p]
ok("card banne se order nahi gaya",len(placed())==0)
live.verify_sl.__defaults__=(0.2,)
print(req("/api/live/approve",{"id":m["id"]})); time.sleep(1.2)
p=live.find(m["id"]); print(p["status"],p["msg"],placed())
ok("haan ke baad 1 order, SL ke saath",p["status"]=="PLACED" and p["slOk"] and len(placed())==1 and placed()[0]["stopLossPrice"]>0)
ok("dobara haan nahi chalta",req("/api/live/approve",{"id":m["id"]})[0]==400 and len(placed())==1)
req("/api/live/close",{"id":"p1"}); ok("trade band",mock.ST["pos"]==[])
# --- agent ka card
B.S["cfg"]["maxCostR"]=9
def sig(t,e,sl): return {"type":"signal","pair":"XAUUSD","side":"BUY","t":t,"entry":e,"sl":sl,"tp":e+2*(e-sl),"within":3,"shape":{"oppPct":5}}
B.S["lastPrice"]["XAUUSD"]=px; t=int(time.time())//300*300
req("/ev",sig(t-600,px+3,px-15),tok=False); ok("paper record kachcha: asli card nahi",not [x for x in live.L()["props"] if x["src"]=="agent"])
for i in range(40): B.S["trades"].append({**B.make_trade({"pair":"ETHUSD","side":"BUY","t":i,"entry":10,"sl":9,"tp":12},True,1,["pair:ETHUSD"],""),"status":"CLOSED","R":1.8 if i%2 else -1.1,"gross":1,"cost":.1,"closedAt":time.time()-90000,"pnl":1})
B.S["rules"].clear(); B.S["lastPrice"]["XAUUSD"]=px
req("/ev",sig(t,px+3,px-15),tok=False); a=[x for x in live.L()["props"] if x["src"]=="agent"]; ok("ab card bana",len(a)==1); a=a[0]
req("/api/live/approve",{"id":a["id"]}); time.sleep(.3); ok("entry tak ruka hai",a["status"]=="ARMED" and len(placed())==2)
mock.ST["force"]={"XAUUSDT":a["entry"]+.5}; market._cache.clear(); time.sleep(5); print(a["status"],a["msg"]); ok("entry aate hi order",a["status"]=="PLACED" and len(placed())==3)
# --- gadbad
def man(): 
    x=req("/api/live/manual",{"pair":"XAUUSD","side":"BUY","sl":px-20,"tp":px+60}); return x[1].get("r") or x
mock.ST["pos"]=[]; mock.ST["orders"]=[]; mock.ST["mode"]="nosl"; x=man(); req("/api/live/approve",{"id":x["id"]}); time.sleep(2); y=live.find(x["id"]); ok("SL na lage to khatra dikhe: "+y["msg"],y["slOk"] is False and any("🚨" in z for z in msgs))
mock.ST["pos"]=[]; mock.ST["mode"]="reject"; x=man(); req("/api/live/approve",{"id":x["id"]}); y=live.find(x["id"]); ok("reject: "+y["msg"],y["status"]=="FAILED")
n=len(placed()); mock.ST["mode"]="timeout"; x=man(); 
o=shark._http; shark._http=lambda *a,**k:o(*a,**{**k,"timeout":1}); req("/api/live/approve",{"id":x["id"]}); time.sleep(4); y=live.find(x["id"]); ok("timeout: dobara nahi bheja: "+y["status"],y["status"]=="UNKNOWN" and len(placed())==n+1)
shark._http=o; mock.ST["mode"]="ok"; mock.ST["pos"]=[]; mock.ST["bal"]=48900; live.refresh(True); ok("2% loss par lock",bool(live.L()["lock"]) and req("/api/live/manual",{"pair":"XAUUSD","side":"BUY","sl":px-20})[0]==400)
mock.ST["pos"]=[{"positionId":"z","contractPair":"XAUUSDT","quantity":1,"positionType":"LONG"}]; s,j=req("/api/live/stop",{}); ok("sab roko",s==200 and mock.ST["pos"]==[] and not live.L()["on"])
# --- app paper + chart
s,j=req("/api/paper/order",{"pair":"BTCUSD","side":"BUY","sl":48000,"tp":50500}); ok("paper order",s==200)
s,j=req("/api/chart?pair=XAUUSD&tf=15"); ok(f"future candles {j['fc'] and (j['fc']['pUp'],j['fc']['k'],len(j['fc']['candles']))}",bool(j["fc"]))
print(open(B.LOG_F,encoding="utf-8").read()[-1500:] if "Traceback" in open(B.LOG_F,encoding="utf-8").read() else "log saaf")

# --- app ka apna 9/21 signal (extension ke bina)
import random, indicator
rnd=random.Random(8); p0=3600; base=[]
for i in range(3000):
    q=[p0]
    for _ in range(20): p0+=rnd.gauss(0,1.2); q.append(p0)
    base.append([0,q[0],max(q),min(q),q[-1],1])
R0=indicator.read(base); bx=next(x for x in R0["box"] if x["i"]>900); tx=next(x for x in R0["tri"] if x["i"]>900)
def feed_at(i):
    cur=int(time.time())//300*300; w=[list(x) for x in base[i-480:i+2]]
    for j,x in enumerate(w): x[0]=cur-(len(w)-1-j)*300
    return cur,w
keep=market.klines; B.S["cfg"].update(own=True,tf15=False,tf60=False); B.S["bias"].clear(); B.S["lastPrice"].clear(); B.S["lastPrice"]["XAUUSD"]=1; B.S["rules"]["kind:tri"]="skip"
rn=B.now
for name,g in (("box",bx),("triangle",tx)):
    B.SCAN.clear(); n0=len(B.S["trades"]); m0=len(msgs); cur,w=feed_at(g["i"]); market.klines=lambda *a,**k:(w,"Shark"); B.now=lambda:cur+10; B.own_scan(); new=B.S["trades"][n0:]
    ok(f"app ne khud {name} pakda", any(x["src"]=="auto5" and x["kind"]==name[:3] and (x["side"]=="BUY")==(g["d"]>0) for x in new))
    if name=="triangle": ok("triangle skip, bina message", not new[-1]["taken"] and "triangle" in new[-1]["why"] and not any("RAAY" in m for m in msgs[m0:]))
    n1=len(B.S["trades"]); B.SCAN.clear(); B.own_scan(); ok("wahi signal dobara nahi", len(B.S["trades"])==n1)
req("/ev",{"type":"signal","pair":"XAUUSD","side":"BUY","t":5,"entry":10,"sl":9,"tp":12},tok=False); ok("extension ka double signal nahi gina", len(B.S["trades"])==n1)
# --- bias ki taraf khud trade
d1=lambda f,x:{"t":rn()*1000,"pair":"XAUUSD","final":f,"score":3*x,"d":{"dir":x,"txt":""},"h4":{"dir":x,"why":""},"h1":{"dir":x,"why":""},"m15":{"dir":x,"why":""},"note":""}
gd=bx["d"]; sd="BUY" if gd>0 else "SELL"; ot="SELL" if gd>0 else "BUY"; B.S["cfg"].update(maxCostR=2,trendOnly=True); B.S["rules"].clear(); B.S["trades"].clear()
for f,x,want in ((sd,gd,True),(ot,-gd,False)):
    B.SCAN.clear(); B.S["trades"].clear(); cur,w=feed_at(bx["i"]); B.S["bias"]["XAUUSD"]=d1(f,x); B.now=lambda:cur+10; B.own_scan(); z=[q for q in B.S["trades"] if q["kind"]=="box"]; ok(f"bias {'saath' if want else 'ulta'}: {'liya' if want else 'nahi liya'}", bool(z) and z[0]["taken"]==want)
B.S["cfg"]["auto"]=False; B.SCAN.clear(); B.S["trades"].clear(); B.S["bias"]["XAUUSD"]=d1(sd,gd); B.own_scan(); ok("khud trade band: sirf record", B.S["trades"] and not B.S["trades"][0]["taken"]); B.S["cfg"]["auto"]=True
te=None
for i in range(700,2900):
    for x in (1,-1):
        g=indicator.trend_entry(base[i-480:i+1],x)
        if g and not te: te=(i,x)
B.S["cfg"].update(tf5=False,tf15=True); B.SCAN.clear(); B.S["trades"].clear(); i,x=te; cur=int(time.time())//900*900; w=[list(q) for q in base[i-480:i+2]]
for j,q in enumerate(w): q[0]=cur-(len(w)-1-j)*900
B.S["bias"]["XAUUSD"]=d1("BUY" if x>0 else "SELL",x); B.now=lambda:cur+10; B.own_scan(); z=[q for q in B.S["trades"] if q["kind"]=="trend"]; ok("trend + pullback trade khud liya", bool(z) and z[0]["taken"] and z[0]["src"]=="auto15")
e=z[0]["entry"]; r=z[0]["risk"]
B.S["draw"]["XAUUSD"]=[{"type":"hline","p":[{"t":1,"v":e+x*r*.5}]}]; B.SCAN.clear(); B.S["trades"].clear(); B.own_scan(); ok("aapki line raaste me: aadha size", B.S["trades"][0]["size"]==.5 and "mark:near" in B.S["trades"][0]["tags"]); B.S["draw"].clear()
ok("trend ka record bina asli card nahi", not B.live.kind_ok("trend") and B.live.kind_ok("box"))
B.S["cfg"].update(tf5=True,tf15=False,tf60=False)
market.klines=keep; B.now=rn; B.S["cfg"]["own"]=False
s,j=req("/api/chart?pair=BTCUSD&tf=5"); I=j["ind"]; ok("chart par EMA, X, box, triangle", len(I["f"])==len(j["k"]) and I["x"] and I["box"] and I["tri"])
s,j=req("/api/draw",{"pair":"BTCUSD","items":[{"id":"a","type":"hline","p":[{"t":5,"v":48000}],"c":"#089981","w":2},{"id":"b","type":"trend","p":[{"t":5,"v":1}]},{"type":"<script>","p":[{"t":1,"v":1}]}]}); ok("marking save, galat wali chhodi", j["r"]["n"]==1 and req("/api/draw?pair=BTCUSD")[1]["items"][0]["p"][0]["v"]==48000 and "48000" in open(B.STATE_F,encoding="utf-8").read())
s,j=req("/api/chart?pair=BTCUSD&tf=5&bars=1000"); k=[x[0] for x in j["k"]]; ok(f"purani history {len(k)}", len(k)>=990 and all(b-a==300 for a,b in zip(k,k[1:])) and len(j["ind"]["f"])==len(k))
# --- report GitHub par: nakli GitHub, pehle 403 phir theek
import http.server as HS
GC={"code":403,"put":[]}
class GHH(HS.BaseHTTPRequestHandler):
    def log_message(s,*a): pass
    def _r(s,c,o): d=json.dumps(o).encode(); s.send_response(c); s.send_header("Content-Length",str(len(d))); s.end_headers(); s.wfile.write(d)
    def do_GET(s): s._r(200,{"sha":"abc"})
    def do_PUT(s): d=json.loads(s.rfile.read(int(s.headers["Content-Length"]))); GC["put"].append((s.headers["Authorization"],d["branch"],d["sha"])); s._r(GC["code"],{})
gs=HS.ThreadingHTTPServer(("127.0.0.1",0),GHH); threading.Thread(target=gs.serve_forever,daemon=True).start(); B.GH_URL=f"http://127.0.0.1:{gs.server_port}"
m0=len(msgs); req("/ev",{"type":"ghtoken","token":"github_pat_x"},tok=False); wait(lambda: any("Contents" in m for m in msgs[m0:])); ok("token kamzor: wajah batayi", any("Contents" in m for m in msgs[m0:]))
m0=len(msgs); B.push_github("reports/latest.md","x"); ok("wahi galti dobara nahi batayi", not any("GitHub" in m for m in msgs[m0:]))
GC["code"]=200; B.GH_T["t"]=0; B.gh_retry(); ok("theek hote hi report gayi", B.S["sent"]["gh"]=="ok" and any("✅ GitHub" in m for m in msgs[m0:]) and GC["put"][-1]==("Bearer github_pat_x","reports","abc"))
# --- 4H trend breakout: nakli candles, poora chakkar
B.S["cfg"].update(auto=True,swing=True,own=False); keep3=market.klines; rn3=B.now; B.S["trades"].clear(); swing.SEEN.clear(); c4=int(time.time())//14400*14400
flat=[[c4-(200-i)*14400,100+(i%2),102,99,100+(i%2),0] for i in range(200)]; sc=[]
dsg=[1]; dd=lambda:[[c4//86400*86400-(300-i)*86400,z,z+.4,z-.4,z+dsg[0]*.1,0] for i in range(300) for z in [100+dsg[0]*i*.3]]
def kl(pair,tf,n,ttl=4,prio=False): return (sc,"Shark") if pair=="BTCUSD" and tf=="240" else (dd(),"Shark") if tf=="D" else ([],None)
market.klines=kl; pr=B.pairs; B.pairs=lambda:["BTCUSD"]; at=[c4]
def bar(o,h,l,c,run=None): sc.append([at[0],o,h,l,c,0]); at[0]+=14400
def scan(p): sc.append([at[0],p,p,p,p,0]); swing.SEEN.clear(); B.now=lambda:at[0]+20; swing.scan(); sc.pop()
sc+=flat; scan(100); ok("range me koi trade nahi", not B.S["trades"] and swing.PLAN["BTCUSD"]["hi"]==102 and swing.PLAN["BTCUSD"]["dir"]==1)
bar(101,106,100,105); dsg[0]=-1; m0=len(msgs); scan(105); t=B.S["trades"][-1]; ok("1D trend ulta: bharosa kam, sirf record, bina message", not t["taken"] and t["pts"]<4 and "bharosa" in t["why"] and len(msgs)==m0)
dsg[0]=1; B.S["trades"].clear(); scan(105); t=B.S["trades"][-1]; ok("4H breakout par bharose wala BUY", t["side"]=="BUY" and t["status"]=="OPEN" and t["taken"] and t["pts"]>=4 and t["tp"] is None and t["entry"]==105 and t["sl"]<97)
s0=t["sl"]; bar(105,141,104,140); scan(140); ok("SL peeche chala", t["sl"]>s0+15 and t["status"]=="OPEN")
scan(t["sl"]-1); ok("chalti candle me SL laga, profit bacha", t["status"]=="CLOSED" and t["exit"]=="TRAIL" and t["R"]>0 and any("Bharosa" in m for m in msgs))
def tr0(): return {**B.make_trade({"pair":"BTCUSD","side":"BUY","t":0,"entry":100,"sl":90,"tp":None,"kind":"swing","tf":"240"},True,1,[],"x","swing"),"status":"OPEN","opened":0,"best":100}
q=tr0(); e=[]; swing.step(q,[1,100,112,99,111],4,e,True,.1,.1); a1=q["sl"]; swing.step(q,[2,111,111,106,107],4,e,True,.1,.1); ok("mazboot ulti candle: cost to cost ya behtar", q["sl"]>=100 and q["be"])
q=tr0(); B.S["cfg"]["half12"]=True; swing.step(q,[1,100,121,99,118],4,e,True,.1,.1); swing.step(q,[2,118,118,80,85],4,e,True,.1,.1); ok("aadha munafa 1:2 par", q["half"]==2 and q["status"]=="CLOSED" and 1<q["gross"]<2); B.S["cfg"]["half12"]=False
ok("naye tareeke ka asli card nahi", not B.live.kind_ok("swing"))
# --- 5m din ka breakout + bina fees
wd=int(time.time())//86400*86400
while (wd//86400+3)%7!=2: wd-=86400                 # Budhvaar
f5=[[wd-(400-i)*300,200,200.5,199.5,200+(i%2)*.1,0] for i in range(400)]; x5=[]; at5=[wd]
D5=lambda up:[[wd-(300-i)*86400,z-1,z+5,z-5,z,0] for i in range(300) for z in [200-(299-i)*up*1.0]]
upd=[1]
def kl5(pair,tf,n,ttl=4,prio=False): return ((f5+x5)[-500:],"Shark") if tf=="5" else (D5(upd[0]),"Shark") if tf=="D" else ([],None)
def b5(o,h,l,c): x5.append([at5[0],o,h,l,c,0]); at5[0]+=300
def sc5(p): x5.append([at5[0],p,p,p,p,0]); swing.SEEN.clear(); B.now=lambda:at5[0]+20; swing.scan(); x5.pop()
market.klines=kl5; B.S["trades"].clear(); B.S["cfg"].update(day5=True,swing=False,box1=False,fees=False)
b5(200,200.5,199.5,200); sc5(200); L=swing.PLAN5["BTCUSD"]; ok("aaj ke level: open +/- aadhi range", L["hi"]==205 and L["lo"]==195 and L["dir"]==1 and L["ok"] and not B.S["trades"])
b5(200,203,199,202); b5(202,206.5,202,206); upd[0]=-1; sc5(206); z=B.S["trades"]; ok("1D trend ulta: sirf record", len(z)==1 and not z[0]["taken"])
upd[0]=1; z.clear(); m0=len(msgs); sc5(206); t=z[-1]; ok("5m breakout BUY, SL aadhi range", t["taken"] and t["status"]=="OPEN" and t["entry"]==206 and t["sl"]==201 and swing.PLAN5["BTCUSD"]["done"] and any("DIN KA BREAKOUT" in m for m in msgs[m0:]))
b5(206,207,204,204.5); b5(204.5,207,204,206.8); sc5(206.8); ok("din me ek hi trade", len(z)==1)
while at5[0]<wd+86400: b5(210,211,209,211)
sc5(211); ok("din khatam par exit, bina fees natija, fees alag likhi", t["exit"]=="DIN" and t["R"]==1.0 and t["net"]<1 and t["cost"]>0)
B.S["cfg"].update(day5=False,fees=True); market.klines=kl
mo=wd-2*86400; gd=[[mo-(120-i)*86400,99,105,95,100+i*.1,0] for i in range(120)]; gr=swing.real_days("XAUUSD",gd); Lg=swing.levels5([[mo+300*i,200,201,199,200] for i in range(3)],gr)
ok("gold: Monday ka kal Friday hai, weekend candle nahi", len(gr)<len(gd) and len(swing.real_days("BTCUSD",gd))==120 and gr[-1][0]==mo-3*86400 and Lg["hi"]==205 and .25<=Lg["comp"]<=1.2)
s,j=req("/api/state"); ok("app ko swing record mila", s==200 and j["swing"]["day5"]["n"]>=1); market.klines=keep3; B.now=rn3; B.pairs=pr; B.S["cfg"]["swing"]=False
# --- "saara data erase karo": ek hi baar zero, backup pehle, Telegram bacha rahe
sf=B.STATE_F; dd=B.DATA; B.DATA=tempfile.mkdtemp(); B.STATE_F=os.path.join(B.DATA,"state.json")
old={**json.loads(json.dumps(B.DEFAULT_STATE)),"acct":{"bal":9879,"start":10000},"trades":[{"id":1}],"learnLog":[{"t":1,"txt":"x"}],"userRules":{"a":"skip"},"draw":{"BTCUSD":[1]},"tg":{"token":"T","chatId":"5"},"cfg":{"riskPct":2},"sent":{"r3":1,"r4":1}}
json.dump(old,open(B.STATE_F,"w")); z=B.load(); bk=[f for f in os.listdir(B.DATA) if f.startswith("backup_")]
ok("reset: sab zero, Telegram bacha", z["acct"]["bal"]==10000 and not z["trades"] and not z["learnLog"] and not z["userRules"] and not z["draw"] and z["cfg"]["riskPct"]==1 and z["tg"]["token"]=="T" and z["rules"]["tf:5"]=="skip")
ok("reset: backup me purana poora", len(bk)==1 and json.load(open(os.path.join(B.DATA,bk[0])))["acct"]["bal"]==9879)
z["trades"]=[{"id":2}]; json.dump(z,open(B.STATE_F,"w")); ok("reset: dobara nahi chalta", len(B.load()["trades"])==1 and len([f for f in os.listdir(B.DATA) if f.startswith("backup_")])==1)
os.remove(B.STATE_F); z=B.load(); json.dump(z,open(B.STATE_F,"w")); ok("reset: naye PC par bekaar me nahi chalta", len(B.load()["thoughts"])==0)
cp=shutil.copy2; json.dump(old,open(B.STATE_F,"w")); shutil.copy2=lambda *a: (_ for _ in ()).throw(OSError("bhara")); ok("reset: backup na bane to kuch na mite", B.load()["acct"]["bal"]==9879); shutil.copy2=cp
B.STATE_F=sf; B.DATA=dd
req("/ev",{"type":"backup","key":"book","data":{"a":"ह"}},tok=False); ok("extension ka backup", any(f.startswith("backup_chrome_book") for f in os.listdir(dd)))
# --- port 8765 koi aur rok le (WinError 10013 / 10048): app doosre par khule, aur do agent kabhi saath na chalein
import subprocess,socket,app
P2=os.path.join(tempfile.mkdtemp(),"b"); os.makedirs(os.path.join(P2,"data")); app.BASE=P2; ev={k:v for k,v in os.environ.items() if k!="ST_PORT"}; ev["ST_BASE"]=P2
hold=socket.socket()
hold.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE if os.name=="nt" else socket.SO_REUSEADDR,1)
hold.bind(("0.0.0.0",8765)); hold.listen(1)
run2=lambda: subprocess.Popen([sys.executable,os.path.join(HERE,"..","trader","brain.py")],env=ev,cwd=P2)
def pidf():
    try: return int(open(os.path.join(P2,"data","brain.pid")).read())
    except (OSError,ValueError): return 0
p1=run2(); u=wait(app.alive,40); ok("port band: app doosre port par "+str(u), bool(u) and not u.endswith(":8765") and U.urlopen(u+"/app").status==200)
p2=run2(); ok("doosra agent: purana band, naya chala", wait(lambda: p1.poll() is not None and pidf()==p2.pid and app.alive(),40) and p2.poll() is None)
p2.kill(); p2.wait(); hold.close(); p3=run2(); ok("port khula to wapas 8765", wait(lambda: (app.alive() or "").endswith(":8765"),40)); p3.kill()
print(open(os.path.join(P2,"data","brain.log"),encoding="utf-8").read() if os.path.exists(os.path.join(P2,"data","brain.log")) else os.listdir(os.path.join(P2,"data")))
if os.name=="nt":
    raw=open(live.keyfile()).read(); ok("Windows tijori: key band hai aur khulti hai",'"dpapi"' in raw and B.live.vault.load(live.keyfile())["secret"]=="sekret")
    import run; ok("Edge ya Chrome mila: "+str(app.browser()),bool(app.browser()))
    run.BASE,run.DATA,run.APP=BB,os.path.join(BB,"data"),os.path.join(HERE,".."); ok("desktop icon",run.ensure_shortcut() and os.path.exists(os.path.join(os.environ["USERPROFILE"],"Desktop","Signal Trader.lnk"))); print(open(run.LOG,encoding="utf-8").read() if os.path.exists(run.LOG) else "")
print("FAIL:",FAILS,flush=True); os._exit(1 if FAILS else 0)
