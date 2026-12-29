// Signal Agent v2 - aapki roz wali Chrome me, aapke khule TradingView tab me kaam karta hai.
// Naya tab khud nahi kholta, koi tab band nahi karta.
importScripts("detect.js", "book.js", "bias.js", "brain.js");

const CHART_URL = "https://in.tradingview.com/chart/wOr8neSG/";
const DEFAULTS = {
  autoStart: true,   // PC/Chrome restart ke baad khud chalu
  biasOn: true,      // 1D/4H/1H/15m bias background me
  ownWindow: true,   // agent apni alag (minimize) window me kaam kare, aapka tab na chhede
  token: "",      // secret.json se aata hai (GitHub par nahi jata)
  chatId: "",
  symbols: [
    "OANDA:XAUUSD", "CRYPTO:BTCUSD", "BINANCE:SOLUSDT", "CRYPTO:XRPUSD",
    "CRYPTO:BNBUSD", "CRYPTO:ETHUSD", "OKX:METAUSDT.P", "OKX:GOOGLUSDT.P"
  ],
  idleSeconds: 120,      // itni der mouse/keyboard na chhuo tab saare pairs check honge
  waitAfterSwitch: 9,    // symbol badalne ke baad chart banne ka intezaar (sec)
  nearPx: 32,            // box aakhri candle ke kitna paas ho
  blockMin: 25,          // same pair + same signal dobara kitne min tak na bheje
  resultAfterMin: 60,    // signal ke kitne min baad result check karein
  reportHour: 21,        // roz raat 9 baje report
  enabled: true,
  waPhone: "",          // aapka WhatsApp number, jaise 919876543210 (panel me bharo)
  waEnabled: true,
  waReports: true,       // results / seekh / report bhi WhatsApp par
  useWatchlist: true,    // pairs TradingView ki side wali watchlist se lo
  minSamples: 10,        // kitne result ke baad agent khud faisla karega
  weakBelow: 40,         // isse kam % sahi = kamzor signal
  strongAbove: 65,       // isse zyada % sahi = majboot signal
  muteWeak: false,       // kamzor signal bhejna band karo?
  signalCandle: true,    // jis candle par box aaye usi par message (candle band hone ka intezar nahi)
  smallSignals: false,   // chhote triangle (Pullback Buy/Sell Signal) bhi bhejo?
  slMode: "rule",        // rule = aapka niyam (rejection candle / paas wala pullback), swing, atr, points, learned
  ruleLook: 5,           // rule: pichhli kitni candles me pullback/rejection dhoondhna (signal candle samet)
  ruleSlBuf: 0.1,        // rule: SL level ke kitna neeche/upar (ATR ka guna) - aapki marking se seekhta hai
  ruleEntryBuf: 0.02,    // rule: entry signal candle ke high/low se kitna upar/neeche (ATR ka guna)
  entryWithin: 3,        // itni candles me entry trigger na ho to signal cancel
  entryPts: { BTCUSD: 25 },  // entry signal candle ke high/low se kitne POINT aage (pair-wise). Na ho to ruleEntryBuf (ATR)
  trail: true,           // 1:1 par SL cost-to-cost, 1:2 par SL 1:1 ... (har 1R par)
  rejSkip: false,        // signal candle par ulti taraf 50%+ wick ho to alert mat bhejo (record me rahega)
  slLookback: 10,        // swing: kitni candles peeche dekhna
  slBuffer: 0,           // swing: SL ke neeche/upar extra jagah (ATR ka guna, jaise 0.2)
  slAtr: 1.5,            // atr mode: kitne ATR
  slPoints: 5,           // points mode: kitne points (sab pairs ke liye)
  slPointsPair: {},      // points mode: pair-wise, jaise {"XAUUSD": 5, "BTCUSD": 300}
  rr: 2,                 // target = risk x rr
  tradeMaxHours: 8,      // itne ghante me SL/TP na lage to trade band maano
  slLearn: true,         // aapke chart par lagaye Long/Short Position tool se SL style seekho
  learned: null          // seekhi hui style (agent khud bharega)
};
let forceNext = false;

// ---------------- Apne aap update ----------------
// Extension folder me nayi files aate hi (version.txt badla) agent khud reload ho jata hai.
// Settings, WhatsApp number, seekh - sab waise hi rehte hain.
async function fileVersion() {
  try { return (await (await fetch(chrome.runtime.getURL("version.txt"), { cache: "no-store" })).text()).trim(); } catch (e) { return null; }
}
async function checkSelfUpdate() {
  const v = await fileVersion(), mine = chrome.runtime.getManifest().version;   // jo version abhi sach me chal raha hai
  if (!v || v === mine) return false;
  const { reloadTry } = await chrome.storage.local.get("reloadTry");
  if (reloadTry && reloadTry.v === v && Date.now() - reloadTry.t < 10 * 60000) return false;   // reload ka chakkar na bane
  await log(`Naya version mila (${mine} → ${v}), agent reload ho raha hai...`);
  await chrome.storage.local.set({ updatedFrom: mine, reloadTry: { v, t: Date.now() } });
  chrome.runtime.reload();
  return true;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (s) => (s || "").split(":").pop();
let running = false;

// Telegram token/chatId: aapke PC ki secret.json file me (public code me nahi)
const SECRET_P = fetch(chrome.runtime.getURL("secret.json")).then((r) => r.json()).catch(() => ({}));
async function getCfg() {
  const sec = await SECRET_P;
  const s = await chrome.storage.local.get("cfg");
  const cfg = s.cfg || {};
  if (sec.token && (!cfg.token || !cfg.chatId)) {          // ek baar storage me bhi rakh lo
    cfg.token = cfg.token || sec.token; cfg.chatId = cfg.chatId || sec.chatId;
    await chrome.storage.local.set({ cfg });
  }
  return { ...DEFAULTS, ...sec, ...cfg };
}
async function setCfg(patch) {
  const { cfg = {} } = await chrome.storage.local.get("cfg");
  await chrome.storage.local.set({ cfg: { ...cfg, ...patch } });
}
async function setStatus(text, mode = "idle") {
  await chrome.storage.local.set({ status: { text, mode, t: Date.now() } });
}
function timeStr(t = Date.now()) {
  return new Date(t).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
}

async function log(msg) {
  const t = new Date().toLocaleString("en-IN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const line = `[${t}] ${msg}`;
  console.log(line);
  const { logs = [] } = await chrome.storage.local.get("logs");
  logs.push(line);
  while (logs.length > 300) logs.shift();
  await chrome.storage.local.set({ logs });
}

// ------------------------------ Telegram ------------------------------
async function tg(method, fields = {}, photoBlob = null) {
  const c = await getCfg();
  const fd = new FormData();
  if (!("chat_id" in fields)) fd.append("chat_id", c.chatId);
  for (const k in fields) fd.append(k, fields[k]);
  if (photoBlob) fd.append("photo", photoBlob, "chart.png");
  const r = await fetch(`https://api.telegram.org/bot${c.token}/${method}`, { method: "POST", body: fd });
  return r.json();
}
// Telegram + WhatsApp dono par (reports / results ke liye)
async function sayAll(text) {
  await say(text);
  const c = await getCfg();
  if (c.waReports !== false) await sendWhatsApp(text, null);
}
async function say(text) {
  try { await tg("sendMessage", { text }); } catch (e) { await log("Telegram error: " + e.message); }
}

// ------------------------------ Learning journal ------------------------------
// Har signal: {sym, side, price, t, trend, hour, result: null | {pct, win}}
async function getJournal() { return (await chrome.storage.local.get("journal")).journal || []; }
async function saveJournal(j) {
  while (j.length > 1000) j.shift();
  await chrome.storage.local.set({ journal: j });
}

function trendText(side, trend) {
  if (trend === "pata nahi") return "Trend saaf nahi dikha.";
  const withTrend = (side === "BUY" && trend === "UP") || (side === "SELL" && trend === "DOWN");
  const lines = trend === "UP" ? "neeli 9 EMA narangi 21 EMA ke UPAR hai (uptrend)" : "neeli 9 EMA narangi 21 EMA ke NEECHE hai (downtrend)";
  return withTrend
    ? `Trend: ${lines}. Ye signal TREND KE SAATH hai, aise signal aam taur par zyada majboot hote hain.`
    : `Trend: ${lines}. Ye signal TREND KE ULTA hai, isme risk zyada hai, dhyan se.`;
}

function stats(list) {
  const done = list.filter((e) => e.result);
  const wins = done.filter((e) => e.result.win).length;
  return { total: list.length, done: done.length, wins, rate: done.length ? Math.round((wins * 100) / done.length) : null };
}

function alignment(side, trend) {
  if (trend !== "UP" && trend !== "DOWN") return "unknown";
  return (side === "BUY" && trend === "UP") || (side === "SELL" && trend === "DOWN") ? "with" : "against";
}

// Self-learning: pichhle results se is signal ki taakat tay karo
function strengthOf(j, sym, side, trend, c) {
  const al = alignment(side, trend);
  const done = j.filter((e) => e.result && !e.result.expired && e.side === side && alignment(e.side, e.trend) === al);
  const alTxt = al === "with" ? "trend ke saath" : al === "against" ? "trend ke ulta" : "trend saaf nahi";
  const pairDone = done.filter((e) => short(e.sym) === short(sym));
  let pool = null, scope = "";
  if (pairDone.length >= c.minSamples) { pool = pairDone; scope = `${short(sym)} ${side} (${alTxt})`; }
  else if (done.length >= c.minSamples) { pool = done; scope = `sab pairs ke ${side} (${alTxt})`; }
  if (!pool) {
    return { level: "learning", text: `🧠 Abhi seekh raha hoon: is tarah ke signal ka ${Math.max(pairDone.length, done.length)}/${c.minSamples} result mila hai.` };
  }
  const wins = pool.filter((e) => e.result.win).length;
  const rate = Math.round((wins * 100) / pool.length);
  if (rate < c.weakBelow) return { level: "weak", rate, text: `⚠️ KAMZOR signal: mere record me ${scope} sirf ${wins}/${pool.length} (${rate}%) sahi gaye.` };
  if (rate > c.strongAbove) return { level: "strong", rate, text: `⭐ MAJBOOT signal: mere record me ${scope} ${wins}/${pool.length} (${rate}%) sahi gaye.` };
  return { level: "normal", rate, text: `🙂 Normal signal: mere record me ${scope} ${wins}/${pool.length} (${rate}%) sahi gaye.` };
}

// Jab bhi kisi pair ka price dikhe, uske purane signals ka result check karo
async function evaluate(sym, price) {
  if (!price) return;
  const c = await getCfg();
  const j = await getJournal();
  let changed = false;
  for (const e of j) {
    if (e.result || e.sl || short(e.sym) !== short(sym)) continue;
    const age = (Date.now() - e.t) / 60000;
    if (age < c.resultAfterMin) continue;
    if (age > 6 * 60) { e.result = { pct: 0, win: false, expired: true }; changed = true; continue; }
    const pct = ((price - e.price) / e.price) * 100 * (e.side === "BUY" ? 1 : -1);
    e.result = { pct: Math.round(pct * 100) / 100, win: pct > 0, after: Math.round(age), exit: price };
    changed = true;
    const s = stats(j.filter((x) => short(x.sym) === short(e.sym) && x.side === e.side));
    await sayAll(
      `📘 Seekh: ${short(e.sym)} ${e.side}\n` +
      `${timeStr(e.t)} par ${e.price} par signal aaya tha.\n` +
      `${Math.round(age)} min baad price ${price} hai → ${pct >= 0 ? "+" : ""}${e.result.pct}% ${e.result.win ? "✅ sahi gaya" : "❌ ulta gaya"}\n` +
      `Us waqt: ${e.trend === "UP" ? "uptrend" : e.trend === "DOWN" ? "downtrend" : "trend saaf nahi"}.\n` +
      `Ab tak ${short(e.sym)} ${e.side}: ${s.done} me se ${s.wins} sahi${s.rate !== null ? ` (${s.rate}%)` : ""}.`
    );
  }
  if (changed) await saveJournal(j);
}

function buildReport(j, days = 1) {
  const since = Date.now() - days * 86400000;
  const list = j.filter((e) => e.t >= since);
  if (!list.length) return `📊 Report (${days === 1 ? "aaj" : days + " din"}): koi signal nahi aaya.`;
  const all = stats(list);
  let out = `📊 Report (${days === 1 ? "aaj" : "pichhle " + days + " din"})\n` +
    `Signals: ${all.total} | result mila: ${all.done} | sahi: ${all.wins}${all.rate !== null ? ` (${all.rate}%)` : ""}\n\nPair-wise:\n`;
  const pairs = [...new Set(list.map((e) => short(e.sym)))];
  for (const p of pairs) {
    const s = stats(list.filter((e) => short(e.sym) === p));
    out += `• ${p}: ${s.total} signal, ${s.done ? `${s.wins}/${s.done} sahi` : "result baaki"}\n`;
  }
  // Seekh (lessons)
  const lessons = [];
  const withT = stats(list.filter((e) => (e.side === "BUY" && e.trend === "UP") || (e.side === "SELL" && e.trend === "DOWN")));
  const against = stats(list.filter((e) => (e.side === "BUY" && e.trend === "DOWN") || (e.side === "SELL" && e.trend === "UP")));
  if (withT.done >= 2 && against.done >= 2)
    lessons.push(`Trend ke saath wale signal ${withT.rate}% sahi, trend ke ulta wale ${against.rate}% sahi.`);
  const buy = stats(list.filter((e) => e.side === "BUY")), sell = stats(list.filter((e) => e.side === "SELL"));
  if (buy.done >= 2 && sell.done >= 2) lessons.push(`BUY ${buy.rate}% sahi, SELL ${sell.rate}% sahi.`);
  const hours = {};
  for (const e of list.filter((x) => x.result && !x.result.expired)) {
    const h = e.hour; hours[h] = hours[h] || { n: 0, w: 0 }; hours[h].n++; if (e.result.win) hours[h].w++;
  }
  const best = Object.entries(hours).filter(([, v]) => v.n >= 2).sort((a, b) => b[1].w / b[1].n - a[1].w / a[1].n)[0];
  if (best) lessons.push(`Sabse achha time: ${best[0]}:00 se ${+best[0] + 1}:00 ke beech (${best[1].w}/${best[1].n} sahi).`);
  if (all.done < 10) lessons.push("Abhi data kam hai, 1-2 hafte baad seekh zyada pakki hogi.");
  out += `\n🧠 Seekh:\n${lessons.map((l) => "• " + l).join("\n")}`;
  return out;
}

// ------------------------------ Tab helpers ------------------------------
async function findTvTab(tickNow = false) {
  const c = await getCfg();
  if (c.ownWindow !== false) { const t = await agentTab(); return t && t.wait && !tickNow ? null : t; }
  const tabs = await chrome.tabs.query({ url: "*://*.tradingview.com/chart/*" });
  if (!tabs.length) return null;
  return tabs.find((t) => t.url.includes("wOr8neSG")) || tabs.find((t) => t.active) || tabs[0];
}
// Agent ki apni background window (minimize). Aapka TradingView tab sirf aapke liye.
async function agentTab() {
  const st = await chrome.storage.local.get(["agentTabId", "agentWinAt", "agentBusy"]);
  let t = null, w = null;
  if (st.agentTabId) {
    try {
      t = await chrome.tabs.get(st.agentTabId);
      w = await chrome.windows.get(t.windowId, { populate: true });
      if (!/tradingview\.com\/chart/.test(t.url || t.pendingUrl || "") || w.tabs.length > 1) t = null;   // aapne isme aur tab khole: ye window aapki
    } catch (e) { t = null; }
  }
  if (t) {
    // Aap abhi isi window ko dekh rahe ho: agent ruk kar intezar karta hai, nayi window NAHI kholta.
    if (w.focused && w.state !== "minimized" && Date.now() - (st.agentWinAt || 0) > 20000) {
      const busy = (st.agentBusy || 0) + 1;
      await chrome.storage.local.set({ agentBusy: busy });
      if (busy < 15) return { wait: "agent wali window khuli hai, use minimize karo to check shuru hoga" };
      t = null;                                             // 15 minute se use kar rahe ho: ye window ab aapki
    } else {
      if (st.agentBusy) await chrome.storage.local.set({ agentBusy: 0 });
      if (w.state !== "minimized") { try { await chrome.windows.update(w.id, { state: "minimized" }); } catch (e) { /* ignore */ } }
      if (t.discarded) await chrome.tabs.reload(t.id);
      return t;
    }
  }
  // Pakki rok: 30 minute me ek se zyada nayi window kabhi nahi
  if (Date.now() - (st.agentWinAt || 0) < 30 * 60000) return { wait: "agent window band ho gayi, thodi der me ek nayi khulegi" };
  await chrome.storage.local.set({ agentWinAt: Date.now(), agentBusy: 0 });
  w = await chrome.windows.create({ url: CHART_URL, focused: false, state: "minimized" });
  t = w.tabs[0];
  await chrome.storage.local.set({ agentTabId: t.id });
  try { await chrome.tabs.update(t.id, { autoDiscardable: false, muted: true }); } catch (e) { /* ignore */ }
  try { await chrome.windows.update(w.id, { state: "minimized" }); } catch (e) { /* ignore */ }
  await log("Agent ki apni background window khuli (minimize). Aapka chart tab free hai.");
  return { ...t, justOpened: true };
}
// Purani galti se khuli extra agent windows band karo. Sirf wahi jo is extension ne kholi aur mute ki thi,
// jisme ek hi TradingView tab hai. Aapka tab (jahan se command aayi), group wale tab aur saamne wali window kabhi nahi.
async function closeStrayWindows(keepTab) {
  const { agentTabId } = await chrome.storage.local.get("agentTabId");
  let n = 0, left = 0;
  for (const w of await chrome.windows.getAll({ populate: true })) {
    if (w.type !== "normal" || w.tabs.length !== 1 || w.focused) continue;
    const t = w.tabs[0];
    if (!/tradingview\.com\/chart\/wOr8neSG/.test(t.url || t.pendingUrl || "") || t.id === agentTabId) continue;
    const ours = t.mutedInfo && t.mutedInfo.muted && t.mutedInfo.extensionId === chrome.runtime.id;
    if (!ours || t.pinned || t.id === keepTab.id || w.id === keepTab.windowId || (t.groupId !== undefined && t.groupId !== -1)) { left++; continue; }
    try { await chrome.windows.remove(w.id); n++; } catch (e) { left++; }
  }
  await log(`Extra agent windows band ki: ${n}`);
  return { n, left };
}

async function pageInfo(tabId) {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const p = document.querySelector(".chart-markup-table.pane");
      if (!p) return null;
      const r = p.getBoundingClientRect();
      const parts = document.title.split(" ");
      const ticker = (parts[0] || "").toUpperCase();
      const price = parseFloat((parts[1] || "").replace(/,/g, "")) || null;
      let full = ticker;
      for (const e of document.querySelectorAll("[data-symbol-full]")) {
        const v = e.getAttribute("data-symbol-full");
        if (v && v.toUpperCase().split(":").pop() === ticker) { full = v; break; }
      }
      return { rect: { x: r.x, y: r.y, width: r.width, height: r.height }, dpr: devicePixelRatio, ticker, full, price };
    }
  });
  return res && res.result;
}

// TradingView ki side wali watchlist se pairs padho
async function getWatchlist(tabId) {
  try {
    const [r] = await chrome.scripting.executeScript({
      target: { tabId },
      func: async () => {
        const clean = (arr) => [...new Set((arr || []).filter((x) => typeof x === "string" && x.includes(":") && !x.startsWith("###")))];
        // 1) TradingView ka apna data (poori list, scroll ki zarurat nahi)
        for (const path of ["/api/v1/symbols_list/active/", "/api/v1/symbols_list/custom/"]) {
          try {
            const res = await fetch(path, { credentials: "include" });
            if (!res.ok) continue;
            const data = await res.json();
            const lists = Array.isArray(data) ? data : [data];
            const active = lists.find((l) => l && l.active) || lists[0];
            const syms = clean(active && active.symbols);
            if (syms.length) return { from: "api", syms };
          } catch (e) { /* try next */ }
        }
        // 2) Screen par dikh rahi watchlist
        const syms = clean([...document.querySelectorAll("[data-symbol-full]")].map((e) => e.getAttribute("data-symbol-full")));
        return { from: "screen", syms };
      }
    });
    return (r && r.result) || { from: "none", syms: [] };
  } catch (e) {
    return { from: "none", syms: [] };
  }
}

async function pairsToCheck(tabId, c) {
  if (c.useWatchlist) {
    const w = await getWatchlist(tabId);
    if (w.syms.length) {
      const { lastWatchlist = [] } = await chrome.storage.local.get("lastWatchlist");
      const added = w.syms.filter((x) => !lastWatchlist.includes(x)).map(short);
      const removed = lastWatchlist.filter((x) => !w.syms.includes(x)).map(short);
      if (lastWatchlist.length && (added.length || removed.length)) {
        await sayAll(`📋 Watchlist badli:${added.length ? "\n➕ Jode: " + added.join(", ") : ""}${removed.length ? "\n➖ Hataye: " + removed.join(", ") : ""}\nAb ${w.syms.length} pairs dekh raha hoon.`);
      }
      await chrome.storage.local.set({ lastWatchlist: w.syms });
      return w.syms;
    }
    const { lastWatchlist = [] } = await chrome.storage.local.get("lastWatchlist");
    if (lastWatchlist.length) { await log("Watchlist abhi nahi padh paya, pichhli list use kar raha hoon."); return lastWatchlist; }
  }
  return c.symbols;
}

async function barVisible(tabId, show) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (s) => { const b = document.getElementById("sa-bar"); if (b) b.style.visibility = s ? "visible" : "hidden"; },
      args: [show]
    });
  } catch (e) { /* ignore */ }
}

// Jo tab screen par dikh raha hai uski chart wali jagah ki photo (patti chhupa kar)
async function grabPane(tab, info) {
  await barVisible(tab.id, false);
  await sleep(120);
  let url;
  try { url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" }); }
  finally { await barVisible(tab.id, true); }
  const bmp = await createImageBitmap(await (await fetch(url)).blob());
  const { x, y, width, height } = info.rect;
  const d = info.dpr;
  const cv = new OffscreenCanvas(Math.round(width), Math.round(height));
  const g = cv.getContext("2d", { willReadFrequently: true });
  g.imageSmoothingEnabled = false;
  g.drawImage(bmp, x * d, y * d, width * d, height * d, 0, 0, cv.width, cv.height);
  const img = g.getImageData(0, 0, cv.width, cv.height);
  const png = await cv.convertToBlob({ type: "image/png" });
  return { img, png };
}

async function checkVisible(tab, c, symbolLabel) {
  const info = await pageInfo(tab.id);
  if (!info) { await log("Chart abhi load nahi hua"); return; }
  const sym = symbolLabel || info.full;
  await evaluate(sym, info.price);
  const { img, png } = await grabPane(tab, info);
  const sides = detectSignals(img, c.nearPx);
  const trend = emaTrend(img, lastCandleX(img));
  await log(`${short(sym)}: ${sides.length ? "signal " + sides.join(",") : "kuch nahi"} (trend ${trend})`);
  const { lastSent = {} } = await chrome.storage.local.get("lastSent");
  for (const side of sides) {
    const key = short(sym) + "|" + side;
    if (Date.now() - (lastSent[key] || 0) <= c.blockMin * 60000) continue;
    lastSent[key] = Date.now();
    await chrome.storage.local.set({ lastSent });
    const j = await getJournal();
    const st = strengthOf(j, sym, side, trend, c);
    j.push({ sym, side, price: info.price, t: Date.now(), trend, hour: new Date().getHours(), result: null, strength: st.level });
    await saveJournal(j);
    if (st.level === "weak" && c.muteWeak) {
      await log(`${short(sym)} ${side}: kamzor signal (${st.rate}%), mute hai isliye nahi bheja (record me rakha).`);
      continue;
    }
    const s = stats(j.filter((x) => short(x.sym) === short(sym) && x.side === side));
    const emoji = side === "BUY" ? "🟢" : "🔴";
    const caption =
      `${emoji} ${side} signal - ${short(sym)}\n` +
      `Price: ${info.price ?? "?"} | Time: ${timeStr()}\n\n` +
      `${st.text}\n\n` +
      `${trendText(side, trend)}\n\n` +
      (s.done ? `Pichhla record (${short(sym)} ${side}): ${s.done} me se ${s.wins} sahi.\n` : "") +
      `${c.resultAfterMin} min baad main bataunga ye signal sahi gaya ya nahi.\n` +
      `Entry se pehle chart khud check karein.`;
    try {
      const r = await tg("sendPhoto", { caption }, png);
      if (!r.ok) await say(caption);
      await log(`Telegram bheja: ${side} ${short(sym)}`);
    } catch (e) { await log(`Telegram error: ${e.message}`); }
    const wa = `${emoji} *${side} signal - ${short(sym)}*\nPrice: ${info.price ?? "?"} | ${timeStr()}\n` +
      `Trend: ${trend === "UP" ? "uptrend" : trend === "DOWN" ? "downtrend" : "saaf nahi"}` +
      `${(side === "BUY" && trend === "UP") || (side === "SELL" && trend === "DOWN") ? " (trend ke saath ✅)" : trend === "pata nahi" ? "" : " (trend ke ulta ⚠️)"}\n` +
      (shape && shape.group === "big" ? `⚠️ Rejection candle: ${shape.oppPct}% wick (${shape.oppATR} ATR)\n` : "") +
    `${st.level === "strong" ? "⭐ Majboot" : st.level === "weak" ? "⚠️ Kamzor" : st.level === "normal" ? "🙂 Normal" : "🧠 Seekh raha hoon"}${st.rate !== undefined ? ` (${st.rate}% record)` : ""}\n` +
      `Entry se pehle chart khud check karein.`;
    await sendWhatsApp(wa, png);
  }
}

// ------------------------------ WhatsApp Web ------------------------------
// Aapke khule WhatsApp Web tab me, aapke apne number ki chat me message bhejta hai.
async function blobToDataUrl(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return "data:image/png;base64," + btoa(bin);
}

async function waExec(tabId, func, args = []) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
  return r && r.result;
}

// Page ke andar chalne wale chhote kaam
function waBoxReady() {
  const box = document.querySelector('footer div[contenteditable="true"]');
  return box ? (box.textContent || "").trim().length : -1;
}
function waClickSend() {
  const sels = ['[data-icon="send"]', '[data-icon="wds-ic-send-filled"]', 'button[aria-label="Send"]', 'button[aria-label="भेजें"]'];
  for (const s of sels) {
    const el = document.querySelector(s);
    if (el) { (el.closest("button") || el.closest('[role="button"]') || el).click(); return true; }
  }
  return false;
}
// Photo bhejne ka asli tareeka: Attach (+/📎) button -> Photos wala file input -> file daalo
async function waAttachPhoto(dataUrl) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const blob = await (await fetch(dataUrl)).blob();
  const file = new File([blob], "chart.png", { type: "image/png" });
  const findInput = () => [...document.querySelectorAll('input[type="file"]')]
    .find((i) => /image/.test(i.accept || "")) || null;
  let input = findInput();
  if (!input) {
    const btnSel = ['[data-icon="plus-rounded"]', '[data-icon="attach-menu-plus"]', '[data-icon="plus"]', '[data-icon="clip"]',
      '[data-icon="wds-ic-plus"]', 'button[title="Attach"]', 'div[title="Attach"]', 'button[aria-label="Attach"]', 'button[title="संलग्न करें"]'];
    for (const s of btnSel) {
      const el = document.querySelector("footer " + s) || document.querySelector(s);
      if (el) { (el.closest("button") || el.closest('[role="button"]') || el).click(); break; }
    }
    for (let i = 0; i < 10 && !input; i++) { await sleep(300); input = findInput(); }
  }
  if (!input) return "no-input";
  const dt = new DataTransfer();
  dt.items.add(file);
  input.files = dt.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return "ok";
}
// Backup: paste wala tareeka
async function waPastePhoto(dataUrl) {
  const box = document.querySelector('footer div[contenteditable="true"]');
  if (!box) return false;
  const blob = await (await fetch(dataUrl)).blob();
  const file = new File([blob], "chart.png", { type: "image/png" });
  const dt = new DataTransfer();
  dt.items.add(file);
  box.focus();
  box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  return true;
}
// Photo preview ka apna Send button dabao (neeche wale text box ka nahi)
function waClickPreviewSend() {
  const sels = ['[data-icon="wds-ic-send-filled"]', '[data-icon="send"]', 'div[aria-label="Send"]', 'button[aria-label="Send"]',
    'div[aria-label="भेजें"]', 'button[aria-label="भेजें"]'];
  for (const s of sels) {
    for (const el of document.querySelectorAll(s)) {
      if (el.closest("footer")) continue;
      (el.closest("button") || el.closest('[role="button"]') || el).click();
      return true;
    }
  }
  return false;
}
// Photo preview khula hai? (preview me apna send button hota hai, footer ke bahar)
function waPreviewOpen() {
  return !!document.querySelector('[data-animate-media-editor], div[aria-label="Media editor"], img[src^="blob:"]');
}

async function sendWhatsApp(text, pngBlob) {
  const c = await getCfg();
  if (!c.waEnabled) return;
  const phone = String(c.waPhone || "").replace(/\D/g, "");
  if (!phone) { await log("WhatsApp number set nahi hai (panel > Settings me bharo)."); return; }
  const tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
  if (!tabs.length) { await log("WhatsApp Web tab khula nahi mila, WhatsApp message nahi gaya."); return; }
  const tab = tabs[0];
  try {
    // Apni chat kholo, message pehle se likha hua
    await chrome.tabs.update(tab.id, { url: `https://web.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(text)}` });
    let ready = -1;
    for (let i = 0; i < 90 && ready <= 0; i++) { await sleep(1000); try { ready = await waExec(tab.id, waBoxReady); } catch (e) { /* load ho raha hai */ } }
    if (ready <= 0) { await log("WhatsApp chat nahi khuli (number sahi hai? WhatsApp Web login hai?)"); return; }
    await sleep(800);
    if (!(await waExec(tab.id, waClickSend))) { await log("WhatsApp send button nahi mila."); return; }
    await log("WhatsApp text bheja.");
    if (pngBlob) {
      await sleep(2000);
      const dataUrl = await blobToDataUrl(pngBlob);
      let how = await waExec(tab.id, waAttachPhoto, [dataUrl]);
      if (how !== "ok") {
        await log("WhatsApp attach button nahi mila, paste se try kar raha hoon.");
        await waExec(tab.id, waPastePhoto, [dataUrl]);
        how = "paste";
      }
      let sent = false;
      for (let i = 0; i < 20 && !sent; i++) {
        await sleep(1000);
        sent = await waExec(tab.id, waClickPreviewSend);
      }
      await log(sent ? `WhatsApp photo bheji (${how}).` : "WhatsApp photo nahi gayi (sirf text gaya). Log ka screenshot Claude ko bhejo.");
    }
  } catch (e) {
    await log("WhatsApp error: " + e.message);
  }
}

// ------------------------------ Debugger (symbol type karne ke liye) ------------------------------
const cdp = (tabId, method, params = {}) => chrome.debugger.sendCommand({ tabId }, method, params);

async function pressKey(tabId, key, vk, text) {
  await cdp(tabId, "Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode: vk, text });
  await cdp(tabId, "Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: vk });
}

async function switchSymbol(tabId, symbol) {
  const ticker = short(symbol).toUpperCase();
  const cur = (await chrome.tabs.get(tabId)).title.toUpperCase();
  if (cur.startsWith(ticker + " ")) return true;

  const [r] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => new Promise((res) => {
      const b = document.querySelector("#header-toolbar-symbol-search");
      if (b) b.click();
      setTimeout(() => res(!!(document.activeElement && document.activeElement.tagName === "INPUT")), 800);
    })
  });
  let text = symbol;
  if (!(r && r.result)) {
    const info = await pageInfo(tabId);
    const cx = info.rect.x + info.rect.width / 2, cy = info.rect.y + info.rect.height / 2;
    await cdp(tabId, "Input.dispatchMouseEvent", { type: "mousePressed", x: cx, y: cy, button: "left", clickCount: 1 });
    await cdp(tabId, "Input.dispatchMouseEvent", { type: "mouseReleased", x: cx, y: cy, button: "left", clickCount: 1 });
    await sleep(300);
    const ch = symbol[0];
    await cdp(tabId, "Input.dispatchKeyEvent", { type: "keyDown", key: ch, text: ch, unmodifiedText: ch });
    await cdp(tabId, "Input.dispatchKeyEvent", { type: "keyUp", key: ch });
    await sleep(500);
    text = symbol.slice(1);
  }
  await cdp(tabId, "Input.insertText", { text });
  await sleep(2500);
  await pressKey(tabId, "Enter", 13, "\r");
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    const t = (await chrome.tabs.get(tabId)).title.toUpperCase();
    if (t.startsWith(ticker + " ") || t === ticker) return true;
  }
  await pressKey(tabId, "Escape", 27);
  return false;
}

// ------------------------------ Main logic ------------------------------
async function fullRound(tab, c, force) {
  const prevActive = (await chrome.tabs.query({ active: true, windowId: tab.windowId }))[0];
  if (!tab.active) { await chrome.tabs.update(tab.id, { active: true }); await sleep(1500); }
  const info = await pageInfo(tab.id);
  if (!info) { await log("Chart load nahi mila, round skip"); return; }
  const original = info.full;

  try {
    await chrome.debugger.attach({ tabId: tab.id }, "1.3");
  } catch (e) {
    await log("Tab abhi koi aur tool (jaise Claude) use kar raha hai, baad me try karunga.");
    return;
  }
  const pairs = await pairsToCheck(tab.id, c);
  await log(`${pairs.length} pairs check shuru (aapka symbol: ${original})`);
  try {
    for (const sym of pairs) {
      if (!(await getCfg()).enabled && !force) break;
      if (!force && (await chrome.idle.queryState(15)) === "active") {
        await log("Aap wapas aa gaye, check roka.");
        break;
      }
      await setStatus(`${short(sym)} check ho raha hai...`, "busy");
      try {
        if (!(await switchSymbol(tab.id, sym))) { await log(`${sym}: symbol badal nahi paya`); continue; }
        await sleep(c.waitAfterSwitch * 1000);
        await checkVisible(await chrome.tabs.get(tab.id), c, sym);
      } catch (e) {
        await log(`${sym}: check nahi ho paya (${e.message})`);
      }
    }
  } finally {
    await setStatus("aapka symbol wapas laga raha hai...", "busy");
    try { if (original) await switchSymbol(tab.id, original); } catch (e) { /* ignore */ }
    try { await chrome.debugger.detach({ tabId: tab.id }); } catch (e) { /* ignore */ }
    if (prevActive && prevActive.id !== tab.id) {
      try { await chrome.tabs.update(prevActive.id, { active: true }); } catch (e) { /* ignore */ }
    }
    await chrome.storage.local.set({ lastRound: Date.now() });
    await setStatus(`aakhri round ${timeStr()}`);
    await log("Round khatam, aapka symbol wapas laga diya.");
  }
}

// ------------------------------ Telegram commands ------------------------------
const HELP_TEXT = "Commands:\n" +
  "/status - agent ka haal\n/report - aaj ki report (pair-wise win/loss) + seekh\n/week - 7 din ki report\n/check - abhi saare pairs check karo\n" +
  "/pause - agent roko\n/resume - agent chalao\n/settings - abhi ki saari settings\n\n" +
  "Stop-loss / Target:\n/sl rule 5 - AAPKA NIYAM: rejection candle ya pichhli 5 candles ka paas wala pullback\n/slbuf 0.1 - SL us level se 0.1 ATR door\n/entrybuf 0.02 - entry signal candle se 0.02 ATR aage\n/within 3 - 3 candles me entry na ho to cancel\n/sl swing 10 - SL pichhli 10 candles ke low/high par\n/sl atr 1.5 - SL 1.5 x ATR door\n" +
  "/sl points 5 - SL 5 points door (sab pairs)\n/sl points XAUUSD 5 - sirf XAUUSD ke liye 5 points\n/buffer 0.2 - swing SL me 0.2 ATR extra jagah\n" +
  "/sl learn on|off - chart par aapke Long/Short Position tool se SL seekho\n/learned - kya seekha\n" +
  "/entry BTCUSD 25 - BTC me entry signal candle se 25 point aage\n/rejskip on|off - signal candle par ulti lambi wick (50%+) ho to alert mat bhejo\n/trail on|off - 1:1 par cost-to-cost, 1:2 par 1:1 trailing\n" +
  "/rr 2 - target = risk x 2\n/hours 8 - itne ghante baad trade band maano\n\n" +
  "Signal settings:\n/candle on|off - jis candle par box aaye usi par message\n/small on|off - chhote triangle signal bhi\n" +
  "/mute on|off - kamzor signal mat bhejo\n/wa on|off - WhatsApp (sab kuch)\n/wareport on|off - SL/TP result, seekh, report bhi WhatsApp par";

function settingsText(c) {
  return "⚙️ Settings:\n" +
    `Agent: ${c.enabled ? "CHALU" : "BAND"}\n` +
    (c.slMode === "rule" ? `SL: aapka niyam (pichhli ${c.ruleLook} candles, rejection/pullback) + ${c.ruleSlBuf} ATR | Entry: signal candle + ${c.ruleEntryBuf} ATR, ${c.entryWithin} candles me trigger\n` : "") +
    `SL: ${c.slMode === "learned" && c.learned ? "aapse seekha (" + (c.learned.mode === "swing" ? c.learned.swingN + " candles + " + c.learned.buffer + " ATR" : c.learned.slAtr + " x ATR") + ")" : c.slMode} (${c.slMode === "swing" ? `${c.slLookback} candles${c.slBuffer ? ", buffer " + c.slBuffer + " ATR" : ""}` : c.slMode === "atr" ? c.slAtr + " x ATR" : c.slPoints + " points" + (Object.keys(c.slPointsPair || {}).length ? " | " + Object.entries(c.slPointsPair).map(([k, v]) => k + ":" + v).join(", ") : "")})\n` +
    `Target: 1:${c.rr} | Trailing: ${c.trail !== false ? "ON (1:1→cost-to-cost, 1:2→1:1)" : "OFF"} | Trade max ${c.tradeMaxHours} ghante\n` +
    `Rejection candle wale signal: ${c.rejSkip ? "NAHI bhejta" : "bhejta hoon (chetawani ke saath)"}\n` +
    `Entry points: ${Object.entries(c.entryPts || {}).map(([k, v]) => k + " " + v).join(", ") || "ATR se"}\n` +
    `Same candle alert: ${c.signalCandle !== false ? "ON" : "OFF"} | Chhote signal: ${c.smallSignals ? "ON" : "OFF"}\n` +
    `Kamzor mute: ${c.muteWeak ? "ON" : "OFF"} | WhatsApp: ${c.waEnabled !== false && c.waPhone ? "ON" : "OFF"} | WhatsApp reports: ${c.waReports !== false ? "ON" : "OFF"}`;
}

// "/sl swing 10" jaise command padhkar setting badlo. Jawab text lautao, ya null agar samajh na aaye.
async function applySettingCommand(text) {
  const c = await getCfg();
  const p = text.trim().split(/\s+/);
  const cmd = p[0].toLowerCase().replace(/@.*/, "");
  const num = (x) => { const n = parseFloat(x); return isFinite(n) && n > 0 ? n : null; };
  const onoff = (x) => (/^(on|haan|yes|chalu)$/i.test(x || "") ? true : /^(off|nahi|no|band)$/i.test(x || "") ? false : null);
  let patch = null;
  if (cmd === "/learned") {
    const { slExamples = {} } = await chrome.storage.local.get("slExamples");
    const L = c.learned;
    return `📏 Aapke SL mark: ${Object.keys(slExamples).length}\n` + (L ? `Seekha: ${L.mode === "swing" ? `${L.swingN} candles + ${L.buffer} ATR` : `${L.slAtr} x ATR`}${L.rr ? `, target 1:${L.rr}` : ""}\nLaga hua hai: ${c.slMode === "learned" ? "HAAN" : "NAHI"}` : "Abhi 3 example nahi hue.");
  }
  if (cmd === "/sl") {
    const mode = (p[1] || "").toLowerCase();
    if (mode === "learn") {
      const v = onoff(p[2]);
      if (v === null) return "Aise likho: /sl learn on  ya  /sl learn off";
      await setCfg(v ? { slLearn: true, ...(c.learned ? { slMode: "learned" } : {}) } : { slLearn: false, ...(c.slMode === "learned" ? { slMode: "swing" } : {}) });
      return (v ? "✅ Aapke chart ke SL mark se seekhkar SL lagaunga." + (c.learned ? "" : " (3 example hone ke baad)") : "⏸ Seekhi hui SL style band. Ab /sl wali setting chalegi.") + "\n\n" + settingsText(await getCfg());
    }
    if (mode === "rule" || mode === "niyam") patch = { slMode: "rule", ...(num(p[2]) ? { ruleLook: Math.round(num(p[2])) } : {}) };
    else if (mode === "swing") patch = { slMode: "swing", ...(num(p[2]) ? { slLookback: Math.round(num(p[2])) } : {}) };
    else if (mode === "atr") patch = { slMode: "atr", ...(num(p[2]) ? { slAtr: num(p[2]) } : {}) };
    else if (mode === "points" || mode === "point") {
      if (p.length >= 4 && num(p[3])) patch = { slMode: "points", slPointsPair: { ...(c.slPointsPair || {}), [p[2].toUpperCase().split(":").pop()]: num(p[3]) } };
      else if (num(p[2])) patch = { slMode: "points", slPoints: num(p[2]) };
    }
    if (!patch) return "Aise likho: /sl swing 10  ya  /sl atr 1.5  ya  /sl points 5  ya  /sl points XAUUSD 5  ya  /sl learn on";
    patch.slLearn = false;      // aapne khud setting di, to seekhi hui style hata do
  } else if (cmd === "/rr") { if (num(p[1])) patch = { rr: num(p[1]) }; else return "Aise likho: /rr 2"; }
  else if (cmd === "/entry") {
    if (p.length >= 3 && isFinite(parseFloat(p[2])) && parseFloat(p[2]) >= 0) {
      const pair = p[1].toUpperCase().split(":").pop();
      patch = { entryPts: { ...(c.entryPts || {}), [pair]: parseFloat(p[2]) } };
    } else return "Aise likho: /entry BTCUSD 25  (BTC me entry signal candle se 25 point aage)\nGold ke liye jaise: /entry XAUUSD 0.5";
  }
  else if (cmd === "/window") { const v = onoff(p[1]); if (v === null) return "Aise likho: /window on  ya  /window off"; patch = { ownWindow: v }; }
  else if (cmd === "/rejskip") { const v = onoff(p[1]); if (v === null) return "Aise likho: /rejskip on  (rejection candle wale signal mat bhejo)  ya  /rejskip off"; patch = { rejSkip: v }; }
  else if (cmd === "/trail") { const v = onoff(p[1]); if (v === null) return "Aise likho: /trail on  ya  /trail off"; patch = { trail: v }; }
  else if (cmd === "/slbuf") { const n = parseFloat(p[1]); if (isFinite(n) && n >= 0) patch = { ruleSlBuf: n }; else return "Aise likho: /slbuf 0.1  (SL level se kitna ATR door)"; }
  else if (cmd === "/entrybuf") { const n = parseFloat(p[1]); if (isFinite(n) && n >= 0) patch = { ruleEntryBuf: n }; else return "Aise likho: /entrybuf 0.02"; }
  else if (cmd === "/within") { if (num(p[1])) patch = { entryWithin: Math.round(num(p[1])) }; else return "Aise likho: /within 3  (kitni candles me entry trigger ho)"; }
  else if (cmd === "/buffer") { const n = parseFloat(p[1]); if (isFinite(n) && n >= 0) patch = { slBuffer: n }; else return "Aise likho: /buffer 0.2"; }
  else if (cmd === "/hours") { if (num(p[1])) patch = { tradeMaxHours: num(p[1]) }; else return "Aise likho: /hours 8"; }
  else if (["/candle", "/small", "/mute", "/wa", "/wareport"].includes(cmd)) {
    const v = onoff(p[1]);
    if (v === null) return `Aise likho: ${cmd} on  ya  ${cmd} off`;
    patch = { "/candle": { signalCandle: v }, "/small": { smallSignals: v }, "/mute": { muteWeak: v }, "/wa": { waEnabled: v }, "/wareport": { waReports: v } }[cmd];
  } else return null;
  await setCfg(patch);
  return "✅ Setting badal di.\n\n" + settingsText(await getCfg());
}

async function handleCommands() {
  const c = await getCfg();
  const { tgOffset = 0 } = await chrome.storage.local.get("tgOffset");
  let r;
  try {
    r = await (await fetch(`https://api.telegram.org/bot${c.token}/getUpdates?offset=${tgOffset}&timeout=0`)).json();
  } catch (e) { return; }
  if (!r.ok) return;
  let next = tgOffset;
  for (const u of r.result) {
    next = u.update_id + 1;
    const m = u.message;
    if (!m || String(m.chat.id) !== String(c.chatId) || !m.text) continue;
    const cmd = m.text.trim().split(/\s+/)[0].toLowerCase().replace(/@.*/, "");
    const j = await getJournal();
    if (cmd === "/status") {
      const { lastRound } = await chrome.storage.local.get("lastRound");
      const tab = await findTvTab();
      await say(`🤖 Agent ${c.enabled ? "CHALU" : "BAND"} hai.\nTradingView tab: ${tab ? "khula hai" : "BAND hai (chart khol do)"}\n` +
        `Pairs (${c.useWatchlist ? "watchlist se" : "settings se"}): ${(c.useWatchlist ? ((await chrome.storage.local.get("lastWatchlist")).lastWatchlist || c.symbols) : c.symbols).map(short).join(", ")}\nAakhri pura round: ${lastRound ? timeStr(lastRound) : "abhi nahi hua"}\n` +
        `Kul signals record me: ${j.length}`);
    } else if (cmd === "/ghtoken") {
      const tok = m.text.trim().split(/\s+/)[1] || "";
      try { await tg("deleteMessage", { message_id: String(m.message_id) }); } catch (e) { /* ignore */ }
      if (!/^(github_pat_|ghp_)[A-Za-z0-9_]+$/.test(tok)) await say("Aise likho: /ghtoken github_pat_xxxx (token galat lag raha hai)");
      else if (await brainPost({ type: "ghtoken", token: tok })) await say("🔐 Token mila, message delete kar diya. Check kar raha hoon...");
      else await say("🧠 Trader brain (Python) nahi chal raha, token save nahi hua.");
    } else if (["/paper", "/trader", "/plan", "/treport"].includes(cmd)) {
      await say(await brainText({ "/paper": "paper", "/trader": "rules", "/plan": "plan", "/treport": "report" }[cmd]));
    } else if (cmd === "/bias") {
      await say(await biasText());
    } else if (cmd === "/report") {
      await say(await buildBookReport(1));
    } else if (cmd === "/week") {
      await say(await buildBookReport(7));
    } else if (cmd === "/pause" || cmd === "/stop") {
      await setCfg({ enabled: false }); await say("⏸ Agent ruk gaya. Dobara chalane ke liye /resume likho.");
    } else if (cmd === "/resume" || cmd === "/start") {
      await setCfg({ enabled: true }); await say("▶️ Agent chalu ho gaya.");
    } else if (cmd === "/check") {
      forceNext = true; await say("🔎 Abhi saare pairs check kar raha hoon...");
    } else if (cmd === "/settings") {
      await say(settingsText(c));
    } else {
      const res = await applySettingCommand(m.text.trim());
      if (res) await say(res);
      else await say(HELP_TEXT);
    }
  }
  if (next !== tgOffset) await chrome.storage.local.set({ tgOffset: next });
}

async function dailyReport(c) {
  const now = new Date();
  const today = now.toDateString();
  const { lastReportDay } = await chrome.storage.local.get("lastReportDay");
  if (now.getHours() === c.reportHour && lastReportDay !== today) {
    await chrome.storage.local.set({ lastReportDay: today });
    const rep = await buildBookReport(1), bt = await biasText();
    await chrome.storage.local.set({ eveningBox: { t: Date.now(), text: rep, bias: bt } });
    await sayAll(rep);
    await sayAll(bt);
    if (now.getDay() === 0) await sayAll(await buildBookReport(7));      // Ravivar ko hafte ki report bhi
  }
}

// ======================= DATA MODE (v3) =======================
// TradingView ke andar se indicator ka data seedha padhna - tab peeche ho, Chrome minimize ho,
// ya PC khali na ho, har haal me kaam karta hai. Photo sirf message ke liye li jati hai.

async function execMain(tabId, func, args = []) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func, args });
  return r && r.result;
}

// ---- Ye functions TradingView page ke andar chalte hain ----
function pgHasApi() {
  try { return !!(window.TradingViewApi && TradingViewApi.activeChart && TradingViewApi.activeChart().symbol()); } catch (e) { return false; }
}
function pgSymbol() { try { return TradingViewApi.activeChart().symbol(); } catch (e) { return null; } }
function pgSetSymbol(sym) {
  try { const ch = TradingViewApi.activeChart(); if (ch.symbol() !== sym) ch.setSymbol(sym); return true; } catch (e) { return false; }
}
function pgRead(sym) {
  try {
    const ch = TradingViewApi.activeChart();
    if (ch.symbol() !== sym) return { ready: false, why: "symbol" };
    const s = ch.getAllStudies().find((x) => /9\/21 EMA/i.test(x.name));
    if (!s) return { ready: false, noStudy: true };
    const sa = ch.getStudyById(s.id);
    if (sa.isLoading()) return { ready: false, why: "loading" };
    const st = sa._study, mi = st.metaInfo();
    const idx = {};
    mi.plots.forEach((p, i) => { idx[(mi.styles[p.id] && mi.styles[p.id].title) || p.id] = i; });
    const need = ["Pullback Line Breakout BUY", "Pullback Line Breakdown SELL", "EMA 9", "EMA 21"];
    for (const n of need) if (idx[n] === undefined) return { ready: false, noStudy: true, why: "plot missing: " + n };
    const d = st.data(), bars = ch._chartWidget.model().mainSeries().bars();
    const bl = bars.last(), sl = d.last();
    if (!bl || !sl || bl.value[0] !== sl.value[0]) return { ready: false, why: "sync" };
    const close = bl.value[4], e9 = sl.value[idx["EMA 9"] + 1];
    if (!(e9 > 0) || Math.abs(e9 - close) / close > 0.15) return { ready: false, why: "stale" };
    const g = (r, n) => (idx[n] === undefined ? 0 : r[idx[n] + 1]);
    const rows = [];
    for (let k = bl.index - 3; k <= bl.index; k++) {
      const b = bars.valueAt(k), r = d.valueAt(k);
      if (!b || !r) continue;
      rows.push({ t: b[0], close: b[4], e9: g(r, "EMA 9"), e21: g(r, "EMA 21"),
        buy: !!g(r, "Pullback Line Breakout BUY"), sell: !!g(r, "Pullback Line Breakdown SELL"),
        sbuy: !!g(r, "Pullback Buy Signal"), ssell: !!g(r, "Pullback Sell Signal") });
    }
    const hist = [];
    for (let k = bl.index - 39; k <= bl.index; k++) { const b = bars.valueAt(k); if (b) hist.push([b[0], b[1], b[2], b[3], b[4]]); }
    // poore load hue din ka data (report ke liye)
    const full = [];
    const fi = typeof bars.firstIndex === "function" ? bars.firstIndex() : bl.index - 599;
    for (let k = Math.max(fi, bl.index - 599); k <= bl.index; k++) {
      const b = bars.valueAt(k), r = d.valueAt(k);
      if (!b || !r) continue;
      full.push({ k, t: b[0], o: b[1], h: b[2], l: b[3], c: b[4], e9: g(r, "EMA 9"), e21: g(r, "EMA 21"),
        buy: !!g(r, "Pullback Line Breakout BUY"), sell: !!g(r, "Pullback Line Breakdown SELL") });
    }
    // indicator ki S/R lines (patli, width 1) - bar index ke saath
    let lines = [];
    try {
      const col = [...st._graphics._primitivesCollection.dwglines.get("lines").values()][0];
      lines = [...col._primitiveById.values()].filter((v) => v.width === 1).map((v) => [v.x1, v.x2, v.y1]);
    } catch (e) { /* ignore */ }
    return { ready: true, res: ch.resolution(), close, rows, hist, full, lines };
  } catch (e) { return { ready: false, why: "err " + e.message }; }
}
function pgShapes() {
  try {
    const ch = TradingViewApi.activeChart();
    const ms = ch._chartWidget.model().mainSeries();
    let mintick = null;
    try { const si = ms.symbolInfo(); if (si && si.pricescale) mintick = (si.minmov || 1) / si.pricescale; } catch (e) { /* ignore */ }
    const positions = [];
    for (const s of ch.getAllShapes()) {
      if (!/^(long|short)_position$/.test(s.name)) continue;
      try {
        const sh = ch.getShapeById(s.id);
        const pts = sh.getPoints();
        const pr = sh.getProperties() || {};
        const side = s.name === "long_position" ? "BUY" : "SELL";
        const entry = pts[0].price, t = pts[0].time;
        let stop = null, target = null;
        const sl = pr.stopLevel ?? (pr.inputs && pr.inputs.stopLevel), pl = pr.profitLevel ?? (pr.inputs && pr.inputs.profitLevel);
        if (sl != null && mintick) {
          stop = side === "BUY" ? entry - sl * mintick : entry + sl * mintick;
          if (pl != null) target = side === "BUY" ? entry + pl * mintick : entry - pl * mintick;
        }
        positions.push({ id: s.id, side, t, entry, stop, target, raw: { stopLevel: sl, profitLevel: pl, mintick } });
      } catch (e) { positions.push({ id: s.id, error: String(e) }); }
    }
    let hist = [];
    if (positions.length) {
      const bars = ms.bars(), li = bars.last().index, fi = bars.firstIndex();
      for (let k = Math.max(fi, li - 3000); k <= li; k++) { const b = bars.valueAt(k); if (b) hist.push([b[0], b[1], b[2], b[3], b[4]]); }
      const oldest = Math.min(...positions.filter((p) => p.t).map((p) => p.t));
      if (hist.length && oldest < hist[0][0] + 20 * 300) {
        // purani marking ke liye purana data mangwao (agli baar mil jayega)
        try { ch.setVisibleRange({ from: oldest - 4 * 3600, to: Math.floor(Date.now() / 1000) }); } catch (e) { /* ignore */ }
      }
    }
    return { symbol: ch.symbol(), positions, hist };
  } catch (e) { return { error: String(e), positions: [] }; }
}
async function pgShot() {
  try { const c = await TradingViewApi.takeClientScreenshot(); return c.toDataURL("image/png"); } catch (e) { return null; }
}
// ------------------------------------------------------------

function resSeconds(res) {
  if (/^\d+$/.test(res)) return +res * 60;
  const m = /^(\d*)([SDWM])$/.exec(res || "");
  if (!m) return 300;
  const n = +(m[1] || 1);
  return n * ({ S: 1, D: 86400, W: 604800, M: 2592000 })[m[2]];
}

// ---------------- Aapke SL style se seekhna ----------------
const median = (a) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const stdev = (a) => { if (a.length < 2) return 0; const mu = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - mu) ** 2, 0) / a.length); };

function featuresOf(pos, hist) {
  if (!pos.stop || !hist.length) return null;
  let idx = -1;
  for (let i = 0; i < hist.length; i++) if (hist[i][0] <= pos.t) idx = i;
  if (idx < 15) return null;
  const upto = hist.slice(0, idx + 1);
  const atr = atrOf(upto);
  if (!(atr > 0)) return null;
  const buy = pos.side === "BUY";
  const dist = Math.abs(pos.entry - pos.stop);
  // SL kis swing low/high ke peeche rakha hai: SL ke sabse paas wala swing (jiske baahar SL hai),
  // aur wo swing pehli baar kitni candles peeche dekhne par milta hai (sabse chhoti ginti).
  let swingN = null, buffer = null, bestExt = null;
  for (let n = 2; n <= 40 && n <= upto.length; n++) {
    const look = upto.slice(-n);
    const ext = buy ? Math.min(...look.map((b) => b[3])) : Math.max(...look.map((b) => b[2]));
    const beyond = buy ? pos.stop <= ext + 0.05 * atr : pos.stop >= ext - 0.05 * atr;
    if (!beyond) break;                       // swing SL ke paar chala gaya - ruk jao
    if (bestExt === null || ext !== bestExt) { bestExt = ext; swingN = n; buffer = Math.max(0, (buy ? ext - pos.stop : pos.stop - ext) / atr); }
  }
  // aapke niyam ke hisaab se: SL level se kitna door rakha, aur entry signal candle se kitni door
  let ruleBuf = null, entryBuf = null;
  try {
    const rl = ruleLevels(upto, buy, atr, { ruleEntryBuf: 0, ruleLook: 5, ruleSlBuf: 0 });
    const b = (buy ? rl.level - pos.stop : pos.stop - rl.level) / atr;
    if (b >= -0.05 && b <= 1) ruleBuf = Math.max(0, b);
    const sig = upto[upto.length - 1];
    const eb = (buy ? pos.entry - sig[2] : sig[3] - pos.entry) / atr;
    if (eb >= -0.2 && eb <= 0.6) entryBuf = Math.max(0, eb);
  } catch (e) { /* ignore */ }
  return { slAtr: dist / atr, swingN, buffer, rr: pos.target ? Math.abs(pos.target - pos.entry) / dist : null, atr, ruleBuf, entryBuf };
}

async function learnFromChart(tabId, sym) {
  const c = await getCfg();
  const r = await execMain(tabId, pgShapes);
  if (!r || !r.positions || !r.positions.length) return;
  const { slExamples = {}, slOld = {} } = await chrome.storage.local.get(["slExamples", "slOld"]);
  let changed = 0;
  for (const pos of r.positions) {
    if (!pos.stop) continue;
    const key = short(sym) + "|" + pos.id;
    const sig = [pos.t, pos.entry, pos.stop, pos.target].join(",");
    if (slOld[key] === sig || (slExamples[key] && slExamples[key].sig === sig)) continue;
    const f = featuresOf(pos, r.hist);
    if (!f) continue;
    slExamples[key] = { sig, pair: short(sym), side: pos.side, entry: pos.entry, stop: pos.stop, target: pos.target, at: Date.now(), ...f };
    changed++;
  }
  if (!changed) return;
  await chrome.storage.local.set({ slExamples });
  const ex = Object.values(slExamples);
  await log(`${short(sym)}: aapke ${changed} naye SL mark padhe (kul ${ex.length}).`);
  if (ex.length < 3) {
    await say(`📏 ${short(sym)} par aapka SL mark padh liya. Kul ${ex.length}/3 example. 3 hote hi main aapki SL style seekh lunga.`);
    return;
  }
  // Seekho
  const atrs = ex.map((e) => e.slAtr);
  const sw = ex.filter((e) => e.swingN !== null);
  const rrs = ex.map((e) => e.rr).filter((x) => x);
  const L = {
    examples: ex.length,
    slAtr: Math.round(median(atrs) * 100) / 100,
    atrSpread: Math.round((stdev(atrs) / (median(atrs) || 1)) * 100) / 100,
    swingN: sw.length ? Math.round(median(sw.map((e) => e.swingN))) : null,
    buffer: sw.length ? Math.round(median(sw.map((e) => e.buffer)) * 100) / 100 : null,
    swingShare: Math.round((sw.length / ex.length) * 100),
    rr: rrs.length >= 3 ? Math.round(median(rrs) * 2) / 2 : null
  };
  L.mode = L.swingShare >= 60 && L.swingN ? "swing" : "atr";
  const rb = ex.map((e) => e.ruleBuf).filter((x) => x !== null && x !== undefined);
  const eb = ex.map((e) => e.entryBuf).filter((x) => x !== null && x !== undefined);
  L.ruleSlBuf = rb.length >= 2 ? Math.round(median(rb) * 100) / 100 : null;
  L.ruleEntryBuf = eb.length >= 2 ? Math.round(median(eb) * 100) / 100 : null;
  L.ruleMatch = Math.round((rb.length / ex.length) * 100);
  const patch = { learned: L };
  if (c.slLearn !== false) {
    if (c.slMode === "rule" || L.ruleMatch >= 50) {
      patch.slMode = "rule";                                  // aapka niyam hi chalega, bas "thoda" ka hisaab seekha
      if (L.ruleSlBuf !== null) patch.ruleSlBuf = L.ruleSlBuf;
      if (L.ruleEntryBuf !== null) patch.ruleEntryBuf = L.ruleEntryBuf;
    } else patch.slMode = "learned";
    if (L.rr) patch.rr = L.rr;
  }
  await setCfg(patch);
  await sayAll(`🧠 Aapke ${L.examples} SL mark se seekha:\n` +
    (L.ruleSlBuf !== null ? `• Aapke niyam (rejection candle / paas wala pullback) se ${L.ruleMatch}% marking match hui. SL us level se ~${L.ruleSlBuf} ATR door rakhte ho.\n` : "") +
    (L.ruleEntryBuf !== null ? `• Entry signal candle se ~${L.ruleEntryBuf} ATR aage rakhte ho.\n` : "") +
    (L.mode === "swing"
      ? `• Aap SL aam taur par pichhli ~${L.swingN} candles ke ${"low/high"} ke baahar rakhte ho, ${L.buffer} ATR extra jagah ke saath.\n`
      : `• Aap SL aam taur par entry se ~${L.slAtr} ATR door rakhte ho.\n`) +
    `• ATR ke hisaab se: ${L.slAtr} ATR (farak ${Math.round(L.atrSpread * 100)}%).\n` +
    (L.rr ? `• Target aam taur par 1:${L.rr}.\n` : "") +
    (c.slLearn !== false ? "✅ Ab naye signals par isi style se SL/TP nikalunga. Band karna ho to /sl learn off" : "Seekh rakh li, lekin lagayi nahi (/sl learn on se lagao)."));
}

// ---------------- Stop-loss / Target ----------------
function roundP(x, ref) {
  const d = ref >= 1000 ? 2 : ref >= 10 ? 3 : ref >= 1 ? 4 : 6;
  return Math.round(x * 10 ** d) / 10 ** d;
}
function atrOf(bars, n = 14) {
  const tr = [];
  for (let i = 1; i < bars.length; i++) {
    const [, , h, l] = bars[i], pc = bars[i - 1][4];
    tr.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  const last = tr.slice(-n);
  return last.length ? last.reduce((a, b) => a + b, 0) / last.length : 0;
}
function slDescribe(c, sym) {
  if (c.slMode === "rule") return `aapka niyam (rejection candle / paas wala pullback) + ${c.ruleSlBuf} ATR`;
  if (c.slMode === "learned" && c.learned) {
    const L = c.learned;
    return L.mode === "swing" ? `aapse seekha: ${L.swingN} candles + ${L.buffer} ATR` : `aapse seekha: ${L.slAtr} x ATR`;
  }
  if (c.slMode === "atr") return `${c.slAtr} x ATR`;
  if (c.slMode === "points") return `${(c.slPointsPair || {})[short(sym)] ?? c.slPoints} points`;
  return `pichhli ${c.slLookback} candles ka ${"low/high"}${c.slBuffer ? ` + ${c.slBuffer} ATR jagah` : ""}`;
}
function calcSLTP(c, sym, side, hist, sigT) {
  if (!hist || hist.length < 5) return null;
  let idx = hist.findIndex((b) => b[0] === sigT);
  if (idx < 0) idx = hist.length - 1;
  const upto = hist.slice(0, idx + 1);
  let entry = upto[upto.length - 1][4];
  const atr = atrOf(upto);
  const buy = side === "BUY";
  let sl, ruleWhy = null, pending = false;
  const L = c.learned;
  if (c.slMode === "rule") {
    const pts = (c.entryPts || {})[short(sym)];
    const r = ruleLevels(upto, buy, atr, pts !== undefined && pts !== null ? { ...c, ruleEntryBuf: 0 } : c);
    if (pts !== undefined && pts !== null) { const sg = upto[upto.length - 1]; r.entry = buy ? sg[2] + +pts : sg[3] - +pts; }
    entry = r.entry; sl = r.sl; ruleWhy = r.why; pending = true;
  } else if (c.slMode === "learned" && L) {
    if (L.mode === "swing" && L.swingN) {
      const look = upto.slice(-L.swingN);
      sl = buy ? Math.min(...look.map((b) => b[3])) - (L.buffer || 0) * atr : Math.max(...look.map((b) => b[2])) + (L.buffer || 0) * atr;
    } else sl = buy ? entry - L.slAtr * atr : entry + L.slAtr * atr;
  } else if (c.slMode === "atr") sl = buy ? entry - c.slAtr * atr : entry + c.slAtr * atr;
  else if (c.slMode === "points") { const pts = +((c.slPointsPair || {})[short(sym)] ?? c.slPoints); sl = buy ? entry - pts : entry + pts; }
  else {
    const look = upto.slice(-Math.max(2, c.slLookback));
    sl = buy ? Math.min(...look.map((b) => b[3])) - c.slBuffer * atr : Math.max(...look.map((b) => b[2])) + c.slBuffer * atr;
  }
  let risk = buy ? entry - sl : sl - entry;
  if (!(risk > 0)) { risk = atr || entry * 0.002; sl = buy ? entry - risk : entry + risk; }   // galat side par na ho
  const tp = buy ? entry + risk * c.rr : entry - risk * c.rr;
  return { entry: roundP(entry, entry), sl: roundP(sl, entry), tp: roundP(tp, entry), risk: roundP(risk, entry),
    riskPct: Math.round((risk / entry) * 10000) / 100, atr: roundP(atr, entry), rr: c.rr, why: ruleWhy, pending };
}

// Aapka niyam: rejection (lambi wick) candle ho to uska low, warna pichhli 2-5 candles ka sabse paas wala pullback low
function isRejection(b, buy) {
  const [, o, h, l, cl] = b, body = Math.abs(cl - o), rng = h - l;
  if (!(rng > 0)) return false;
  const wick = buy ? Math.min(o, cl) - l : h - Math.max(o, cl);
  return wick >= 2 * body && wick >= 0.5 * rng;
}
function ruleLevels(upto, buy, atr, c) {
  const n = upto.length, sig = upto[n - 1];
  const entry = buy ? sig[2] + c.ruleEntryBuf * atr : sig[3] - c.ruleEntryBuf * atr;
  const look = upto.slice(-Math.max(2, c.ruleLook));
  const lowOf = (b) => (buy ? b[3] : b[2]);
  const minGap = 0.3 * atr;
  let level = null, why = "";
  // 1) rejection / hammer candle (sabse nayi pehle)
  for (let i = look.length - 1; i >= 0; i--) {
    if (isRejection(look[i], buy) && (buy ? entry - lowOf(look[i]) : lowOf(look[i]) - entry) >= minGap) {
      level = lowOf(look[i]); why = `rejection candle (lambi wick) ka ${buy ? "low" : "high"}`; break;
    }
  }
  // 2) sabse paas wala pullback (swing) low/high
  if (level === null) {
    const cands = [];
    for (let i = 0; i < look.length; i++) {
      const prev = look[i - 1], next = look[i + 1], v = lowOf(look[i]);
      const pivot = (!prev || (buy ? v <= lowOf(prev) : v >= lowOf(prev))) && (!next || (buy ? v <= lowOf(next) : v >= lowOf(next)));
      const isSignal = i === look.length - 1;            // signal candle ka low/high bhi pullback ki tarah ginte hain
      if ((pivot || isSignal) && (buy ? entry - v : v - entry) >= minGap) cands.push(v);
    }
    if (cands.length) { level = buy ? Math.max(...cands) : Math.min(...cands); why = `pichhli ${look.length} candles ka paas wala pullback ${buy ? "low" : "high"}`; }
  }
  // 3) kuch na mile to sabse neecha low / ooncha high
  if (level === null) { level = buy ? Math.min(...look.map(lowOf)) : Math.max(...look.map(lowOf)); why = `pichhli ${look.length} candles ka ${buy ? "sabse neecha low" : "sabse ooncha high"}`; }
  const sl = buy ? level - c.ruleSlBuf * atr : level + c.ruleSlBuf * atr;
  return { entry, sl, level, why };
}

// Book ke final result ko seekh wale record (journal) me bhi daalo
async function syncJournal(sym) {
  const { book = {} } = await chrome.storage.local.get("book");
  const j = await getJournal();
  let ch = false;
  for (const e of j) {
    if (e.result || !e.barT || short(e.sym) !== short(sym)) continue;
    const b = book[`${short(e.sym)}|${e.side}|${e.barT}`];
    if (!b || !b.final) continue;
    e.result = b.outcome === "NOENTRY" ? { win: false, R: 0, pct: 0, outcome: "NOENTRY", expired: true }
      : { win: b.R > 0, R: b.R, pct: 0, outcome: b.outcome, be: b.R === 0 };
    ch = true;
  }
  if (ch) await saveJournal(j);
}

// (purana) Har visit par: khule trades me SL pehle laga ya TP
async function checkTrades(sym, hist, close) {
  if (!hist || !hist.length) return;
  const c = await getCfg();
  const j = await getJournal();
  let changed = false;
  for (const e of j) {
    if (e.result || !e.sl || short(e.sym) !== short(sym)) continue;
    const buy = e.side === "BUY";
    let outcome = null;
    let entered = !e.pending || !!e.entryAt, after = 0;
    for (const b of hist) {
      if (b[0] <= e.barT) continue;                       // signal candle ke baad wali candles
      after++;
      if (!entered) {
        if (buy ? b[2] >= e.entry : b[3] <= e.entry) {
          entered = true; e.entryAt = b[0]; changed = true;
          await sayAll(`📍 ENTRY TRIGGER: ${short(e.sym)} ${e.side} @ ${e.entry}\nAb trade chalu maana. SL ${e.sl} · TP ${e.tp}`);
        } else {
          if (after >= c.entryWithin) { outcome = "NOENTRY"; break; }
          continue;
        }
      }
      const hitSL = buy ? b[3] <= e.sl : b[2] >= e.sl;
      const hitTP = buy ? b[2] >= e.tp : b[3] <= e.tp;
      if (hitSL) { outcome = "SL"; break; }               // dono ek saath = SL maano (safe)
      if (hitTP) { outcome = "TP"; break; }
    }
    const ageH = (Date.now() - e.t) / 3600000;
    if (outcome === "NOENTRY") {
      e.result = { win: false, R: 0, pct: 0, outcome, expired: true };
      changed = true;
      await sayAll(`❌ ${short(e.sym)} ${e.side}: ${c.entryWithin} candles me price entry ${e.entry} tak nahi pahuncha.\nSignal cancel - koi trade nahi.`);
      continue;
    }
    if (!entered) { if (ageH >= c.tradeMaxHours) { e.result = { win: false, R: 0, pct: 0, outcome: "NOENTRY", expired: true }; changed = true; } continue; }
    if (!outcome && ageH < c.tradeMaxHours) continue;
    let R, exit;
    if (outcome === "TP") { R = e.rr; exit = e.tp; }
    else if (outcome === "SL") { R = -1; exit = e.sl; }
    else { exit = close; R = Math.round((((buy ? close - e.entry : e.entry - close) / e.risk)) * 100) / 100; outcome = "TIME"; }
    const pct = Math.round((((exit - e.entry) / e.entry) * 100 * (buy ? 1 : -1)) * 100) / 100;
    e.result = { win: R > 0, R, pct, outcome, exit, mins: Math.round((Date.now() - e.t) / 60000) };
    changed = true;
    const s = stats(j.filter((x) => short(x.sym) === short(e.sym) && x.side === e.side));
    const head = outcome === "TP" ? `🎯 TARGET HIT: ${short(e.sym)} ${e.side}` : outcome === "SL" ? `🛑 STOP-LOSS HIT: ${short(e.sym)} ${e.side}`
      : `⏱ ${c.tradeMaxHours} ghante me SL/TP nahi laga: ${short(e.sym)} ${e.side}`;
    await sayAll(`${head}\nEntry ${e.entry} → ${outcome === "TIME" ? "abhi" : "exit"} ${exit}\nResult: ${R >= 0 ? "+" : ""}${R}R (${pct >= 0 ? "+" : ""}${pct}%) · ${e.result.mins} min\n` +
      `Us waqt trend: ${e.trend === "UP" ? "uptrend" : e.trend === "DOWN" ? "downtrend" : "saaf nahi"}\n` +
      `📘 Ab tak ${short(e.sym)} ${e.side}: ${s.done} me se ${s.wins} sahi${s.rate !== null ? ` (${s.rate}%)` : ""}.`);
  }
  if (changed) await saveJournal(j);
}

async function notifySignal(c, { sym, side, price, trend, png, note, barT, plan, shape }) {
  if (plan) brainPost({ type: "signal", pair: short(sym), side, t: barT, entry: plan.entry, sl: plan.sl, tp: plan.tp, rr: plan.rr,
    within: c.entryWithin || 3, shape: shape ? { oppPct: shape.oppPct, group: shape.group } : null });
  const j = await getJournal();
  const st = strengthOf(j, sym, side, trend, c);
  j.push({ sym, side, price, t: Date.now(), trend, hour: new Date().getHours(), result: null, strength: st.level, barT,
    ...(plan ? { entry: plan.entry, sl: plan.sl, tp: plan.tp, risk: plan.risk, rr: plan.rr, pending: !!plan.pending } : {}) });
  await saveJournal(j);
  if (st.level === "weak" && c.muteWeak) {
    await log(`${short(sym)} ${side}: kamzor signal (${st.rate}%), mute hai isliye nahi bheja (record me rakha).`);
    return false;
  }
  if (shape && shape.group === "big" && c.rejSkip) {
    await log(`${short(sym)} ${side}: rejection candle (${shape.oppPct}% wick), /rejskip on hai isliye nahi bheja.`);
    return false;
  }
  const s = stats(j.filter((x) => short(x.sym) === short(sym) && x.side === side));
  const emoji = side === "BUY" ? "🟢" : "🔴";
  const caption =
    `${emoji} ${side} signal - ${short(sym)}\n` +
    `Price: ${price ?? "?"} | Time: ${timeStr()}${note ? "\n" + note : ""}\n\n` +
    (plan ? (plan.pending ? `📍 Entry: ${plan.entry} (${side === "BUY" ? "signal candle ke high se upar" : "signal candle ke low se neeche"})\n` : "") +
      `🛑 SL: ${plan.sl}   🎯 TP: ${plan.tp}  (1:${plan.rr})\nRisk: ${toUnits(short(sym), plan.risk)} ${unitName(short(sym))} (${plan.riskPct}%)\nSL kyun yahan: ${plan.why || slDescribe(c, sym)}\n` +
      (c.trail !== false ? `Trailing: 1:1 par SL cost-to-cost, 1:2 par SL 1:1 (main message karunga)\n` : "") + `\n` : "") +
    (shape ? shapeText(short(sym), side, shape) + "\n\n" : "") +
    `${st.text}\n\n` +
    `${trendText(side, trend)}\n\n` +
    (s.done ? `Pichhla record (${short(sym)} ${side}): ${s.done} me se ${s.wins} sahi.\n` : "") +
    (plan ? `${plan.pending ? `Price ${plan.entry} tak pahunchega tabhi trade shuru maanunga (${c.entryWithin} candles ke andar). ` : ""}SL ya TP jo pehle lagega, main turant bataunga.\n` : `${c.resultAfterMin} min baad main bataunga ye signal sahi gaya ya nahi.\n`) +
    `Entry se pehle chart khud check karein.`;
  try {
    const r = png ? await tg("sendPhoto", { caption }, png) : await tg("sendMessage", { text: caption });
    if (!r.ok) await say(caption);
    await log(`Telegram bheja: ${side} ${short(sym)}`);
  } catch (e) { await log(`Telegram error: ${e.message}`); }
  const wa = `${emoji} *${side} signal - ${short(sym)}*\nPrice: ${price ?? "?"} | ${timeStr()}\n` +
    (plan ? `${plan.pending ? `📍 Entry: ${plan.entry}\n` : ""}🛑 SL: ${plan.sl}  🎯 TP: ${plan.tp} (1:${plan.rr})\n` : "") +
    `Trend: ${trend === "UP" ? "uptrend" : trend === "DOWN" ? "downtrend" : "saaf nahi"}` +
    `${alignment(side, trend) === "with" ? " (trend ke saath ✅)" : alignment(side, trend) === "against" ? " (trend ke ulta ⚠️)" : ""}\n` +
    `${st.level === "strong" ? "⭐ Majboot" : st.level === "weak" ? "⚠️ Kamzor" : st.level === "normal" ? "🙂 Normal" : "🧠 Seekh raha hoon"}${st.rate !== undefined ? ` (${st.rate}% record)` : ""}\n` +
    `Entry se pehle chart khud check karein.`;
  await sendWhatsApp(wa, png);
}

async function readPair(tabId, sym) {
  await execMain(tabId, pgSetSymbol, [sym]);
  await sleep(1200);
  let r = null;
  for (let i = 0; i < 40; i++) {
    r = await execMain(tabId, pgRead, [sym]);
    if (r && (r.ready || r.noStudy)) break;
    await sleep(400);
  }
  return r;
}

async function dataRound(tab, c) {
  const original = await execMain(tab.id, pgSymbol);
  const pairs = await pairsToCheck(tab.id, c);
  const now = () => Date.now() / 1000;
  const { alerted = {} } = await chrome.storage.local.get("alerted");
  for (const k in alerted) if (Date.now() - alerted[k] > 2 * 86400000) delete alerted[k];
  let checked = 0, noStudyWarned = false;
  try {
    for (const sym of pairs) {
      if (!(await getCfg()).enabled) break;
      await setStatus(`${short(sym)} check ho raha hai...`, "busy");
      let r;
      try { r = await readPair(tab.id, sym); } catch (e) { await log(`${short(sym)}: ${e.message}`); continue; }
      if (!r || !r.ready) {
        await log(`${short(sym)}: data nahi mila (${r ? (r.why || (r.noStudy ? "indicator nahi mila" : "")) : "?"})`);
        if (r && r.noStudy && !noStudyWarned) { noStudyWarned = true; }
        continue;
      }
      checked++;
      brainPost({ type: "bars", pair: short(sym), res: r.res, bars: r.hist });
      await evaluate(sym, r.close);
      try {
        const changed = await updateBook(sym, r.full, await getCfg(), r.lines);
        await tradeEvents(changed, tab.id);
        await syncJournal(sym);
      } catch (e) { await log(`${short(sym)}: book error ${e.message}`); }
      try { await learnFromChart(tab.id, sym); } catch (e) { await log(`${short(sym)}: SL mark padhne me dikkat (${e.message})`); }
      const rs = resSeconds(r.res);
      const lastT = r.rows.length ? r.rows[r.rows.length - 1].t : 0;
      const isClosed = (row) => row.t < lastT;          // iske baad nayi candle aa chuki hai = band
      const found = [];
      // Pehle bheje gaye "chalti candle" wale signal: candle band hone par check karo ki box abhi bhi hai ya hat gaya
      const { pendingForm = {} } = await chrome.storage.local.get("pendingForm");
      for (const [pk, pv] of Object.entries(pendingForm)) {
        if (pv.sym !== short(sym)) continue;
        const row = r.rows.find((x) => x.t === pv.t);
        if (!row) { if (now() - pv.t > rs * 5) delete pendingForm[pk]; continue; }
        if (!isClosed(row)) continue;                    // candle abhi bhi chal rahi hai
        const still = pv.side === "BUY" ? row.buy : row.sell;
        if (still) {
          await sayAll(`✅ ${pv.sym} ${pv.side}: candle band ho gayi, signal PAKKA hai.`);
        } else {
          await sayAll(`⚠️ ${pv.sym} ${pv.side} SIGNAL HAT GAYA!\nCandle band hone se pehle box gayab ho gaya (repaint). Entry mat lo / li ho to dhyan do.`);
          const j = await getJournal();
          for (const e of j) if (short(e.sym) === pv.sym && e.side === pv.side && e.barT === pv.t && !e.result) e.result = { pct: 0, win: false, expired: true, repaint: true };
          await saveJournal(j);
        }
        delete pendingForm[pk];
      }
      await chrome.storage.local.set({ pendingForm });
      for (const row of r.rows) {
        const closed = isClosed(row);
        if (!c.signalCandle && !closed) continue;
        const trend = row.e9 && row.e21 ? (row.e9 > row.e21 ? "UP" : "DOWN") : "pata nahi";
        const list = [];
        if (row.buy) list.push("BUY");
        if (row.sell) list.push("SELL");
        if (c.smallSignals) { if (row.sbuy) list.push("BUY"); if (row.ssell) list.push("SELL"); }
        for (const side of [...new Set(list)]) {
          const key = `${short(sym)}|${side}|${row.t}`;
          if (alerted[key]) continue;
          // bahut purana (2 candle se zyada) ho to sirf yaad rakho, bhejo nahi
          if (lastT - row.t > rs * 2) { alerted[key] = Date.now(); continue; }
          alerted[key] = Date.now();
          found.push({ side, trend, price: row.close, closed, t: row.t });
        }
      }
      await chrome.storage.local.set({ alerted });
      await log(`${short(sym)}: ${found.length ? "signal " + found.map((f) => f.side).join(",") : "kuch nahi"}`);
      for (const f of found) {
        let png = null;
        const url = await execMain(tab.id, pgShot);
        if (url) png = await (await fetch(url)).blob();
        const cNow = await getCfg();              // abhi-abhi seekhi setting bhi lage
        const plan = calcSLTP(cNow, sym, f.side, r.hist, f.t);
        let shape = null;
        try { const fi2 = (r.full || []).findIndex((x) => x.t === f.t); if (fi2 >= 15) shape = candleShape(r.full, fi2, f.side); } catch (e) { /* ignore */ }
        const sentOk = await notifySignal(cNow, { shape, sym, side: f.side, price: plan ? plan.entry : f.price, trend: f.trend, png, barT: f.t, plan,
          note: f.closed ? "Candle band ho chuki hai ✔" : "⏳ Isi chalti candle par box aaya hai. Candle band hone par main pakka/hat-gaya bataunga." });
        if (!f.closed && sentOk !== false) {
          const { pendingForm = {} } = await chrome.storage.local.get("pendingForm");
          pendingForm[`${short(sym)}|${f.side}|${f.t}`] = { sym: short(sym), side: f.side, t: f.t };
          await chrome.storage.local.set({ pendingForm });
        }
      }
    }
  } finally {
    if (original) { try { await execMain(tab.id, pgSetSymbol, [original]); } catch (e) { /* ignore */ } }
    await chrome.storage.local.set({ lastRound: Date.now() });
    await setStatus(`aakhri check ${timeStr()} · ${checked}/${pairs.length} pairs`);
  }
  if (!checked && pairs.length) await log("Koi pair check nahi hua - kya chart par '9/21 EMA Strategy' indicator laga hai?");
}

function keepAwake(on) {
  try { if (on) chrome.power.requestKeepAwake("system"); else chrome.power.releaseKeepAwake(); } catch (e) { /* ignore */ }
}

// Aapne kaha "saara data erase karo": record aur seekh ek baar zero. Pehle PC par backup, tabhi yahan se hatega.
const RESET = "2026-12-29", RESET_KEYS = ["journal", "book", "slExamples", "bias", "biasIdx", "eveningBox", "pendingForm", "logs"];
async function resetOnce() {
  const s = await chrome.storage.local.get(["resetDone", "cfg", ...RESET_KEYS]);
  if (s.resetDone === RESET) return;
  const p = await brainGet("/ping"); if (!p || !p.backup) return;          // PC wala agent naya aur chalu ho tabhi
  for (const key of ["cfg", ...RESET_KEYS]) {
    if (s[key] === undefined) continue;
    const { token, chatId, ...safe } = key === "cfg" ? s.cfg : {};
    if (!(await brainPost({ type: "backup", key, data: key === "cfg" ? safe : s[key] }))) return;
  }
  const cfg = { ...(s.cfg || {}) }; for (const k of ["learned", "ruleSlBuf", "ruleEntryBuf"]) delete cfg[k]; if (cfg.slMode === "learned") delete cfg.slMode;
  const slOld = Object.fromEntries(Object.entries(s.slExamples || {}).map(([k, v]) => [k, v.sig]));          // chart par pade purane mark dobara na seekhe
  await chrome.storage.local.set({ cfg, slOld, resetDone: RESET }); await chrome.storage.local.remove(RESET_KEYS);
  await log("Purana record aur seekh zero kiya (backup PC par).");
}

async function tick(force = false) {
  if (running) return;
  if (await checkSelfUpdate()) return;
  running = true;
  try {
    await handleCommands();
    try { const c0 = await getCfg(); await brainHello(c0); await resetOnce(); await brainPull(); } catch (e) { /* ignore */ }
    if (forceNext) { force = true; forceNext = false; }
    const c = await getCfg();
    await dailyReport(c);
    keepAwake(c.enabled);
    if (!c.enabled && !force) { await setStatus("ruka hua hai"); return; }
    const tab = await findTvTab(true);
    if (!tab) { await log("TradingView chart wala tab khula nahi mila."); await setStatus("chart tab band hai"); return; }

    if (tab.wait) { await setStatus(tab.wait); return; }
    if (tab.justOpened) { await setStatus("agent window load ho rahi hai"); return; }
    if (await execMain(tab.id, pgHasApi)) {
      await dataRound(tab, c);          // naya tareeka: har minute, har haal me
      try { await biasStep(tab, await getCfg(), await pairsToCheck(tab.id, c)); } catch (e) { await log("bias: " + e.message); }
      return;
    }
    if (c.ownWindow !== false) { await setStatus("agent window me chart load nahi hua"); await log("Agent window me TradingView data nahi mila (login/indicator check karo)."); return; }
    // Purana photo wala tareeka (sirf tab jab data na mile)
    await log("TradingView data nahi mila, photo wala tareeka use kar raha hoon.");
    const win = await chrome.windows.get(tab.windowId);
    if (win.state === "minimized") { await setStatus("Chrome minimize hai"); return; }
    await fullRound(tab, c, true);
  } catch (e) {
    await log(`Error: ${e.message}`);
  } finally {
    running = false;
  }
}

// ------------------------------ Start ------------------------------
function ensureAlarm() { chrome.alarms.create("tick", { periodInMinutes: 1 }); }
chrome.runtime.onInstalled.addListener(async (details) => {
  ensureAlarm();
  const v = await fileVersion();
  // khule TradingView tabs me patti + bridge dobara lagao (page refresh ki zarurat nahi)
  try {
    for (const t of await chrome.tabs.query({ url: "*://*.tradingview.com/chart/*" })) {
      await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["content.js"] });
    }
  } catch (e) { /* ignore */ }
  const { updatedFrom } = await chrome.storage.local.get("updatedFrom");
  if (details.reason === "install") {
    await log(`Signal Agent v${v} install ho gaya.`);
    await say(`🤖 Signal Agent v${v} chalu hai. Har signal ke saath Entry/SL/TP milega. Commands ke liye /help likho.`);
  } else {
    await log(`Signal Agent update ho gaya: v${v}`);
    await say(`🔄 Signal Agent update ho gaya${updatedFrom ? ` (v${updatedFrom} → v${v})` : ` (v${v})`}. Aapki saari settings waise hi hain.`);
    await chrome.storage.local.remove("updatedFrom");
  }
});
chrome.runtime.onStartup.addListener(async () => {
  await chrome.storage.local.remove(["userWins", "agentTabId", "agentWinAt", "agentBusy"]);   // restart ke baad tab number naye hote hain
  ensureAlarm();
  const c = await getCfg();
  if (c.autoStart !== false && !c.enabled) await setCfg({ enabled: true });
  await log("Chrome start hua - agent khud chalu ho gaya.");
  setTimeout(() => tick(false), 20000);   // Chrome ko thoda time do, phir agent window kholo
});
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "tick") tick(false); });

chrome.runtime.onMessage.addListener((msg, _s, reply) => {
  if (msg.type === "gotoPair" && _s.tab) {   // bias box me pair par click -> usi tab ka chart us pair par
    (async () => {
      const { lastWatchlist = [] } = await chrome.storage.local.get("lastWatchlist");
      const c = await getCfg();
      const full = [...lastWatchlist, ...(c.symbols || [])].find((s) => short(s) === msg.pair) || msg.pair;
      try { await execMain(_s.tab.id, pgSetSymbol, [full]); } catch (e) { /* ignore */ }
    })();
    reply({ ok: true }); return;
  }
  if (msg.type === "cleanup" && _s.tab) { closeStrayWindows(_s.tab).then((r) => reply({ ok: true, text: `Extra window band: ${r.n}, chhodi: ${r.left}` })); return true; }
  if (msg.type === "runNow") { if (running) forceNext = true; else tick(true); reply({ ok: true }); }
  if (msg.type === "setting") { applySettingCommand(msg.text || "").then((t) => reply({ ok: !!t, text: t || HELP_TEXT })); return true; }
  if (msg.type === "settings") { getCfg().then((c) => reply({ ok: true, text: settingsText(c) })); return true; }
  if (msg.type === "openChart") { chrome.tabs.create({ url: CHART_URL }); reply({ ok: true }); }
  if (msg.type === "report") { buildBookReport(7).then((t) => reply({ text: t })); return true; }
  if (msg.type === "testWhatsApp") {
    (async () => {
      let png = null;
      try {
        const tab = await findTvTab();
        if (tab) { const url = await execMain(tab.id, pgShot); if (url) png = await (await fetch(url)).blob(); }
      } catch (e) { /* bina photo */ }
      await sendWhatsApp("✅ Test: Signal Agent WhatsApp par bhi jud gaya! (neeche chart ki photo aani chahiye)", png);
      reply({ ok: true });
    })();
    return true;
  }
  if (msg.type === "testTelegram") {
    tg("sendMessage", { text: "✅ Test: Signal Agent se message aa raha hai." })
      .then((r) => reply({ ok: r.ok, err: r.description })).catch((e) => reply({ ok: false, err: e.message }));
    return true;
  }
});
