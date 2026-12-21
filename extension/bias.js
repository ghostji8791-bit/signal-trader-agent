// ===================== BIAS (v5.0) =====================
// Har pair ke liye: 1D par kal ka High/Low (PDH/PDL) toota ya nahi,
// 4H aur 1H par trend (price action: higher high/low ya lower high/low),
// 15m par short-term trend. Sab mila kar batata hai: kis side ka trend hai.
// Ye sirf agent ki apni window me chalta hai, aapka chart nahi chhedta.

// ---- page ke andar chalne wale functions ----
function pgRes() { try { return TradingViewApi.activeChart().resolution(); } catch (e) { return null; } }
function pgSetRes(res) {
  try { const ch = TradingViewApi.activeChart(); if (ch.resolution() !== res) ch.setResolution(res); return true; } catch (e) { return false; }
}
function pgBars(sym, res, n, gapSec) {
  try {
    const ch = TradingViewApi.activeChart();
    const cr = ch.resolution(), same = cr === res || (res === "1D" && cr === "D");
    if (ch.symbol() !== sym || !same) return { ready: false, why: "switch" };
    const bars = ch._chartWidget.model().mainSeries().bars();
    const last = bars.last();
    if (!last) return { ready: false, why: "empty" };
    const out = [];
    const fi = typeof bars.firstIndex === "function" ? bars.firstIndex() : last.index - n + 1;
    for (let k = Math.max(fi, last.index - n + 1); k <= last.index; k++) {
      const b = bars.valueAt(k);
      if (b) out.push([b[0], b[1], b[2], b[3], b[4]]);
    }
    if (out.length < 8) return { ready: false, why: "kam data" };
    // naya timeframe sach me load hua? candles ke beech ka sabse chhota gap = timeframe
    let minGap = Infinity;
    for (let i = out.length - 6; i < out.length; i++) if (i > 0) minGap = Math.min(minGap, out[i][0] - out[i - 1][0]);
    if (Math.abs(minGap - gapSec) > gapSec * 0.1) return { ready: false, why: "purana data" };
    return { ready: true, bars: out };
  } catch (e) { return { ready: false, why: "err " + e.message }; }
}

// ---- price action trend ----
function swingsOf(bars, k = 2) {
  const hi = [], lo = [];
  for (let i = k; i < bars.length - k; i++) {
    let isH = true, isL = true;
    for (let j = 1; j <= k; j++) {
      if (!(bars[i][2] > bars[i - j][2] && bars[i][2] >= bars[i + j][2])) isH = false;
      if (!(bars[i][3] < bars[i - j][3] && bars[i][3] <= bars[i + j][3])) isL = false;
    }
    if (isH) hi.push(bars[i][2]);
    if (isL) lo.push(bars[i][3]);
  }
  return { hi, lo };
}
// trend: 1 = upar, -1 = neeche, 0 = range
function trendOf(bars) {
  const { hi, lo } = swingsOf(bars);
  const close = bars[bars.length - 1][4];
  if (hi.length < 2 || lo.length < 2) return { dir: 0, why: "swing kam" };
  const h1 = hi[hi.length - 1], h0 = hi[hi.length - 2], l1 = lo[lo.length - 1], l0 = lo[lo.length - 2];
  if (close > h1) return { dir: 1, why: "last high toota" };
  if (close < l1) return { dir: -1, why: "last low toota" };
  if (h1 > h0 && l1 > l0) return { dir: 1, why: "higher high + higher low" };
  if (h1 < h0 && l1 < l0) return { dir: -1, why: "lower high + lower low" };
  return { dir: 0, why: "range" };
}
// 1D: kal ka High/Low
function dailyOf(bars) {
  const t = bars[bars.length - 1], y = bars[bars.length - 2];
  const pdh = y[2], pdl = y[3], c = t[4];
  let dir = 0, txt = "PDH-PDL ke beech (range)";
  if (c > pdh) { dir = 1; txt = "PDH toota, upar hai"; }
  else if (c < pdl) { dir = -1; txt = "PDL toota, neeche hai"; }
  else if (t[2] > pdh) { dir = -0.5; txt = "PDH fake break (wapas neeche)"; }
  else if (t[3] < pdl) { dir = 0.5; txt = "PDL fake break (wapas upar)"; }
  return { dir, txt, pdh, pdl, price: c };
}

const BIAS_TF = [["1D", 86400, 10], ["240", 14400, 120], ["60", 3600, 150], ["15", 900, 150]];

async function readTF(tabId, sym, res, gap, n) {
  await execMain(tabId, pgSetRes, [res]);
  await sleep(700);
  let r = null;
  for (let i = 0; i < 30; i++) {
    r = await execMain(tabId, pgBars, [sym, res, n, gap]);
    if (r && r.ready) return r.bars;
    await sleep(400);
  }
  return null;
}

async function biasForPair(tabId, sym) {
  await execMain(tabId, pgSetSymbol, [sym]);
  await sleep(1000);
  const got = {};
  for (const [res, gap, n] of BIAS_TF) {
    const b = await readTF(tabId, sym, res, gap, n);
    if (!b) return null;
    got[res] = b;
  }
  const d = dailyOf(got["1D"]);
  const h4 = trendOf(got["240"]), h1 = trendOf(got["60"]), m15 = trendOf(got["15"]);
  const big = d.dir + h4.dir + h1.dir;              // bade timeframe
  const score = big + 0.5 * m15.dir;
  let final, note = "";
  if (score >= 2) final = "BUY";
  else if (score <= -2) final = "SELL";
  else if (score >= 1) final = "BUY (halka)";
  else if (score <= -1) final = "SELL (halka)";
  else final = "MIXED - ruko";
  if (big >= 1.5 && m15.dir < 0) note = "bada trend upar, 15m par pullback chal raha - 15m palatne do, phir BUY";
  if (big <= -1.5 && m15.dir > 0) note = "bada trend neeche, 15m par pullback chal raha - 15m palatne do, phir SELL";
  return { t: Date.now(), pair: short(sym), d, h4, h1, m15, score, final, note };
}

// Har tick me ek pair (agent window me hi). Saare pairs ~10 minute me update.
async function biasStep(tab, c, pairs) {
  if (c.ownWindow === false || c.biasOn === false || !pairs.length) return;
  const { biasIdx = 0, bias = {} } = await chrome.storage.local.get(["biasIdx", "bias"]);
  const sym = pairs[biasIdx % pairs.length];
  const origRes = await execMain(tab.id, pgRes);
  const origSym = await execMain(tab.id, pgSymbol);
  try {
    const r = await biasForPair(tab.id, sym);
    if (r) bias[r.pair] = r;
    else await log(`${short(sym)}: bias ke liye data nahi mila`);
  } catch (e) { await log(`${short(sym)}: bias error ${e.message}`); }
  finally {
    if (origRes) await execMain(tab.id, pgSetRes, [origRes]);
    if (origSym) await execMain(tab.id, pgSetSymbol, [origSym]);
  }
  const keep = new Set(pairs.map(short));
  for (const k in bias) if (!keep.has(k)) delete bias[k];
  await chrome.storage.local.set({ bias, biasIdx: (biasIdx + 1) % pairs.length });
  try { brainPost({ type: "bias", data: bias }); } catch (e) { /* ignore */ }
}

const arrow = (x) => (x > 0 ? "⬆️" : x < 0 ? "⬇️" : "↔️");
async function biasText() {
  const { bias = {} } = await chrome.storage.local.get("bias");
  const rows = Object.values(bias);
  if (!rows.length) return "📊 Bias abhi bana nahi (agent window me 10-15 minute lagenge).";
  let t = "📊 AAJ KA BIAS (1D · 4H · 1H · 15m)\n";
  for (const r of rows) {
    t += `\n${r.pair}: ${r.final}\n  1D: ${r.d.txt} | 4H ${arrow(r.h4.dir)} 1H ${arrow(r.h1.dir)} 15m ${arrow(r.m15.dir)}`;
    if (r.note) t += `\n  👉 ${r.note}`;
  }
  return t;
}
