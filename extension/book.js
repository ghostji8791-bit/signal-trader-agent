// ===================== TRADE BOOK (v4.5) =====================
// Har pair ke chart me jitne BUY/SELL signal hain (poora din), un sab ko aapke niyam se
// "chala kar" dekhta hai: entry mili ya nahi, trailing SL, cost-to-cost, SL ya TP.
// Isi se report: "Gold: 5 trade - 3 win, 2 loss" aur "Maine seekha".

// Pip ka size (sirf jahan "pips" ka matlab saaf hai). Crypto/stock me "points".
const FIAT = ["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF", "SGD", "HKD", "INR", "ZAR", "SEK", "NOK", "MXN", "TRY", "CNH", "PLN", "DKK"];
function pipOf(pair) {
  const p = (pair || "").toUpperCase();
  if (/XAU/.test(p)) return 0.1;                       // Gold: 1 pip = 0.10
  if (/XAG/.test(p)) return 0.01;
  if (/^[A-Z]{6}$/.test(p) && FIAT.includes(p.slice(0, 3)) && FIAT.includes(p.slice(3))) return /JPY/.test(p) ? 0.01 : 0.0001;
  return null;                                          // crypto / stocks: points
}
function unitName(pair) { return pipOf(pair) ? "pips" : "points"; }
function toUnits(pair, dist) { const pip = pipOf(pair); return pip ? Math.round(dist / pip) : Math.round(dist * 100) / 100; }

// Signal candle ka naap: ulti taraf ki wick (rejection) kitni badi hai
function candleShape(full, i, side) {
  const b = full[i], buy = side === "BUY";
  const atr = atrOf(full.slice(0, i + 1).map((x) => [x.t, x.o, x.h, x.l, x.c])) || 1e-9;
  const rng = b.h - b.l, body = Math.abs(b.c - b.o);
  const opp = buy ? b.h - Math.max(b.o, b.c) : Math.min(b.o, b.c) - b.l;
  const oppPct = rng > 0 ? Math.round((opp / rng) * 100) : 0;
  return { opp, oppPct, oppATR: Math.round((opp / atr) * 100) / 100, bodyPct: rng > 0 ? Math.round((body / rng) * 100) : 0,
    rangeATR: Math.round((rng / atr) * 100) / 100, group: oppPct >= 50 ? "big" : oppPct >= 30 ? "mid" : "normal" };
}
function shapeText(pair, side, sh) {
  const dir = side === "BUY" ? "upar" : "neeche";
  const size = `${toUnits(pair, sh.opp)} ${unitName(pair)}`;
  if (sh.group === "big") return `🕯️ ⚠️ REJECTION CANDLE: signal candle ke ${dir} lambi wick - ${sh.oppPct}% (${size}, ${sh.oppATR} ATR), body sirf ${sh.bodyPct}%. Aise signal me aksar entry nahi milti ya loss hota hai.`;
  if (sh.group === "mid") return `🕯️ Candle: ${dir} wick ${sh.oppPct}% (${size}, ${sh.oppATR} ATR), body ${sh.bodyPct}% - thoda dhyan se.`;
  return `🕯️ Candle saaf hai: ${dir} wick sirf ${sh.oppPct}% (${size}), body ${sh.bodyPct}%.`;
}

function localDay(tSec) {
  const d = new Date(tSec * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function sessionOf(tSec) {
  const d = new Date(tSec * 1000), m = d.getHours() * 60 + d.getMinutes();   // India time
  if (m >= 330 && m < 750) return "Asia (5:30am-12:30pm)";
  if (m >= 750 && m < 1110) return "London (12:30pm-6:30pm)";
  if (m >= 1110 || m < 150) return "New York (6:30pm-2:30am)";
  return "Raat (2:30am-5:30am)";
}

// Ek signal ko aage ki candles par chalao
// opt: { slMult, slFixed (price), rr, trail, entryBuf (price), within }
function simulate(full, i, side, c, opt) {
  const buy = side === "BUY";
  const upto = full.slice(0, i + 1).map((b) => [b.t, b.o, b.h, b.l, b.c]);
  const atr = atrOf(upto);
  if (!(atr > 0)) return null;
  const rl = ruleLevels(upto, buy, atr, { ruleEntryBuf: 0, ruleLook: c.ruleLook, ruleSlBuf: c.ruleSlBuf });
  const sig = full[i];
  const entry = buy ? sig.h + opt.entryBuf : sig.l - opt.entryBuf;
  let risk = buy ? entry - rl.sl : rl.sl - entry;
  if (!(risk > 0)) risk = atr;
  if (opt.slFixed) risk = opt.slFixed; else risk = risk * (opt.slMult || 1);
  const sl0 = buy ? entry - risk : entry + risk;
  const tp = buy ? entry + opt.rr * risk : entry - opt.rr * risk;
  const res = { t: sig.t, side, entry, sl: sl0, tp, risk, atr, why: rl.why, trend: sig.e9 && sig.e21 ? (sig.e9 > sig.e21 ? "UP" : "DOWN") : "?",
    entered: false, entryT: null, outcome: "OPEN", R: 0, steps: [], exitT: null, exitPrice: null };
  let curSL = sl0, lockedR = -1;
  for (let j = i + 1; j < full.length; j++) {
    const b = full[j];
    if (!res.entered) {
      if (j - i > opt.within) { res.outcome = "NOENTRY"; res.exitT = b.t; return res; }
      if (buy ? b.h >= entry : b.l <= entry) { res.entered = true; res.entryT = b.t; }
      else continue;
    }
    // pehle SL (safe side), phir TP, phir trailing
    if (buy ? b.l <= curSL : b.h >= curSL) {
      res.R = Math.round(lockedR * 100) / 100; res.exitT = b.t; res.exitPrice = curSL;
      res.outcome = lockedR < 0 ? "SL" : lockedR === 0 ? "BE" : "TRAIL";
      return res;
    }
    if (buy ? b.h >= tp : b.l <= tp) { res.R = opt.rr; res.outcome = "TP"; res.exitT = b.t; res.exitPrice = tp; return res; }
    if (opt.trail) {
      const reached = Math.floor((buy ? b.h - entry : entry - b.l) / risk);
      if (reached >= 1 && reached - 1 > lockedR) {
        lockedR = reached - 1;
        curSL = buy ? entry + lockedR * risk : entry - lockedR * risk;
        res.steps.push({ t: b.t, reached, slAt: curSL, lockedR });
      }
    }
  }
  if (res.entered) {
    const last = full[full.length - 1];
    res.R = Math.round(((buy ? last.c - entry : entry - last.c) / risk) * 100) / 100;
    res.curSL = curSL; res.lockedR = lockedR;
  }
  return res;
}

// Entry kab mili / na mili to market kitna ulta gaya (signal ke baad 24 candle tak)
function entryResearch(full, i, side, entry, slP, risk, within) {
  const LOOK = 24, buy = side === "BUY";
  let ej = null;
  for (let j = i + 1; j < full.length && j <= i + LOOK; j++) { const x = full[j]; if (buy ? x.h >= entry : x.l <= entry) { ej = j; break; } }
  const preEnd = ej === null ? Math.min(full.length - 1, i + LOOK) : ej - 1;
  let worst = 0, slBroke = false;
  for (let j = i + 1; j <= preEnd; j++) { const x = full[j]; worst = Math.max(worst, buy ? entry - x.l : x.h - entry); if (buy ? x.l <= slP : x.h >= slP) slBroke = true; }
  const res = { toEntry: ej === null ? null : ej - i, oppR: Math.round((worst / risk) * 100) / 100, slBroke,
    done: full.length - 1 - i >= LOOK, late: null, mfeR: null };
  if (ej !== null) {
    let best = 0;
    for (let j = ej; j < full.length && j <= ej + LOOK; j++) { const x = full[j]; best = Math.max(best, buy ? x.h - entry : entry - x.l); }
    res.mfeR = Math.round((best / risk) * 100) / 100;
    if (ej - i > within) {
      // der se aayi entry: agar le lete to kya hota (same SL/TP, trailing)
      let cur = slP, lock = -1, out = { o: "OPEN", R: 0 };
      const tp = buy ? entry + 2 * risk : entry - 2 * risk;
      for (let j = ej; j < full.length; j++) {
        const b = full[j];
        if (buy ? b.l <= cur : b.h >= cur) { out = { o: lock < 0 ? "SL" : lock === 0 ? "BE" : "TRAIL", R: lock }; break; }
        if (buy ? b.h >= tp : b.l <= tp) { out = { o: "TP", R: 2 }; break; }
        const rch = Math.floor((buy ? b.h - entry : entry - b.l) / risk);
        if (rch >= 1 && rch - 1 > lock) { lock = rch - 1; cur = buy ? entry + lock * risk : entry - lock * risk; }
      }
      res.late = out;
    }
  }
  return res;
}

function entryBufFor(c, pair, atr) {
  const pts = (c.entryPts || {})[pair];
  return pts !== undefined && pts !== null ? +pts : (c.ruleEntryBuf || 0) * atr;
}

// Har visit par: is pair ke saare signal (load hue din ke) book me daalo / update karo
async function updateBook(sym, full, c, lines) {
  if (!full || full.length < 20) return [];
  const pair = short(sym);
  const { book = {} } = await chrome.storage.local.get("book");
  const lastT = full[full.length - 1].t;
  const pip = pipOf(pair);
  const changed = [];
  for (let i = 15; i < full.length; i++) {
    const b = full[i];
    const sides = [];
    if (b.buy) sides.push("BUY");
    if (b.sell) sides.push("SELL");
    for (const side of sides) {
      if (b.t >= lastT && !c.signalCandle) continue;           // chalti candle (setting ke hisaab se)
      const key = `${pair}|${side}|${b.t}`;
      const prev = book[key];
      if (prev && prev.final && !(prev.outcome === "NOENTRY" && !(prev.research && prev.research.done))) continue;
      const atr = atrOf(full.slice(0, i + 1).map((x) => [x.t, x.o, x.h, x.l, x.c]));
      const base = { rr: c.rr, trail: c.trail !== false, entryBuf: entryBufFor(c, pair, atr), within: c.entryWithin || 3 };
      const r = simulate(full, i, side, c, { ...base, slMult: 1 });
      if (!r) continue;
      // "Agar aisa karte to?" - doosre SL ke saath bhi chala kar dekho
      const v = {};
      for (const m of [1.5, 2]) { const x = simulate(full, i, side, c, { ...base, slMult: m }); if (x) v["x" + m] = { o: x.outcome, R: x.R }; }
      if (pip) for (const pp of [100, 150, 200, 300]) { const x = simulate(full, i, side, c, { ...base, slFixed: pp * pip }); if (x) v["p" + pp] = { o: x.outcome, R: x.R }; }
      const nt = simulate(full, i, side, c, { ...base, slMult: 1, trail: false }); if (nt) v.notrail = { o: nt.outcome, R: nt.R };
      const fin = ["TP", "SL", "BE", "TRAIL", "NOENTRY"].includes(r.outcome) || (Date.now() / 1000 - b.t > (c.tradeMaxHours || 8) * 3600);
      const shape = candleShape(full, i, side);
      const research = entryResearch(full, i, side, r.entry, r.sl, r.risk, base.within);
      const rec = { shape, research, pair, side, t: b.t, day: localDay(b.t), hour: new Date(b.t * 1000).getHours(), session: sessionOf(b.t),
        entry: roundP(r.entry, r.entry), sl: roundP(r.sl, r.entry), tp: roundP(r.tp, r.entry), risk: r.risk, riskUnits: toUnits(pair, r.risk), unit: unitName(pair),
        why: r.why, trend: r.trend, entered: r.entered, entryT: r.entryT, outcome: r.outcome, R: r.R, steps: r.steps,
        exitT: r.exitT, exitPrice: r.exitPrice != null ? roundP(r.exitPrice, r.entry) : null, v, final: fin, rr: c.rr };
      // S/R line ke paas entry? / signal candle ne line cross ki? (sirf naye record me, purana mat badlo)
      if (lines && lines.length && b.k != null && (!prev || prev.lineNear === undefined)) {
        const act = lines.filter((l) => l[0] <= b.k && l[1] >= b.k - 1);
        const up = act.filter((l) => l[2] > r.entry).map((l) => l[2] - r.entry).sort((a, z) => a - z)[0];
        const dn = act.filter((l) => l[2] < r.entry).map((l) => r.entry - l[2]).sort((a, z) => a - z)[0];
        const nr = side === "BUY" ? up : dn;
        rec.lineNear = nr !== undefined && nr <= r.risk;
        rec.crossed = act.some((l) => l[2] >= b.l && l[2] <= b.h);
        rec.lineGap = nr !== undefined ? +(nr / r.risk).toFixed(2) : null;
      }
      const sig = prev ? [prev.outcome, prev.entered, (prev.steps || []).length].join() : "";
      book[key] = { ...(prev || {}), ...rec };
      if (sig !== [rec.outcome, rec.entered, rec.steps.length].join()) changed.push({ key, prev, rec });
    }
  }
  // 15 din se purana hatao
  const cut = Date.now() / 1000 - 15 * 86400;
  for (const k in book) if (book[k].t < cut) delete book[k];
  await chrome.storage.local.set({ book });
  return changed;
}

// Text + chart photo, Telegram aur WhatsApp dono par
async function sayWithPhoto(text, png) {
  if (!png) { await (typeof sayAll === "function" ? sayAll : say)(text); return; }
  try {
    const r = await tg("sendPhoto", { caption: text.slice(0, 1000) }, png);
    if (!r.ok) await say(text);
  } catch (e) { await say(text); }
  const c = await getCfg();
  if (c.waReports !== false) await sendWhatsApp(text, png);
}

// Live trades (jinka alert gaya tha) ke liye har badlaav par message
async function tradeEvents(changed, tabId) {
  if (!changed.length) return;
  const { alerted = {}, sentEvents = {} } = await chrome.storage.local.get(["alerted", "sentEvents"]);
  const say2 = typeof sayAll === "function" ? sayAll : say;
  for (const { key, rec } of changed) {
    if (!alerted[key]) continue;                         // sirf wahi trade jinka signal aapko bheja tha
    const P = rec.pair, S = rec.side, u = rec.unit;
    const ev = (id, text) => { if (sentEvents[key + "#" + id]) return null; sentEvents[key + "#" + id] = Date.now(); return text; };
    const msgs = [];
    if (rec.entered) msgs.push(ev("entry", `📍 ENTRY HO GAYI: ${P} ${S} @ ${rec.entry}\nSL ${rec.sl} (${rec.riskUnits} ${u}) · TP ${rec.tp} (1:${rec.rr})`));
    for (const st of rec.steps || []) {
      msgs.push(ev("step" + st.reached, st.lockedR === 0
        ? `📈 ${P} ${S}: 1:1 pahunch gaya!\n➡️ SL ab COST TO COST karo (entry ${rec.entry}). Ab is trade me loss nahi hoga.`
        : `📈 ${P} ${S}: 1:${st.reached} pahunch gaya!\n➡️ SL ab 1:${st.lockedR} par le jao (${roundP(st.slAt, rec.entry)}). +${st.lockedR}R pakka.`));
    }
    let finalText = null;
    if (rec.final) {
      const t = { TP: `🎯 TARGET HIT: ${P} ${S} → +${rec.R}R (1:${rec.rr})`,
        SL: `🛑 STOP-LOSS HIT: ${P} ${S} → -1R (${rec.riskUnits} ${u} loss)`,
        BE: `🟰 COST TO COST: ${P} ${S} - SL entry par laga. Na profit, na loss (0R).`,
        TRAIL: `✅ TRAILING SL LAGA: ${P} ${S} - SL 1:${rec.R} par laga → +${rec.R}R profit`,
        NOENTRY: `❌ ${P} ${S}: 3 candle me price entry ${rec.entry} tak nahi pahuncha. Signal cancel, koi trade nahi.` }[rec.outcome];
      if (t) finalText = ev("final", t);
    }
    for (const m of msgs) if (m) await say2(m);
    if (finalText) {
      // trade band hua: us waqt ke chart ki photo saath bhejo (entry nahi mili ho to photo nahi)
      let png = null;
      if (rec.outcome !== "NOENTRY" && tabId) {
        try {
          const url = await execMain(tabId, pgShot);
          if (url) png = await (await fetch(url)).blob();
        } catch (e) { /* bina photo */ }
      }
      const extra = rec.outcome === "NOENTRY" ? "" : `\nEntry ${rec.entry} · SL ${rec.sl} · TP ${rec.tp}${rec.exitPrice != null ? ` · Exit ${rec.exitPrice}` : ""}`;
      await sayWithPhoto(finalText + extra, png);
    }
  }
  for (const k in sentEvents) if (Date.now() - sentEvents[k] > 3 * 86400000) delete sentEvents[k];
  await chrome.storage.local.set({ sentEvents });
}

// ------------------------- REPORT -------------------------
function countOf(list) {
  const tr = list.filter((r) => r.entered && r.outcome !== "OPEN");
  const win = tr.filter((r) => r.R > 0).length, loss = tr.filter((r) => r.R < 0).length, be = tr.filter((r) => r.R === 0).length;
  const R = Math.round(tr.reduce((a, r) => a + r.R, 0) * 10) / 10;
  return { trades: tr.length, win, loss, be, R, open: list.filter((r) => r.entered && r.outcome === "OPEN").length,
    noentry: list.filter((r) => r.outcome === "NOENTRY").length, signals: list.length };
}
function line(name, s) {
  if (!s.trades && !s.open) return `• ${name}: ${s.signals} signal, koi trade nahi bana${s.noentry ? ` (${s.noentry} me entry nahi mili)` : ""}`;
  return `• ${name}: ${s.trades} trade → ✅ ${s.win} win, ❌ ${s.loss} loss${s.be ? `, 🟰 ${s.be} cost-to-cost` : ""} | ${s.R >= 0 ? "+" : ""}${s.R}R` +
    (s.open ? ` | ${s.open} abhi chal raha` : "") + (s.noentry ? ` | ${s.noentry} signal me entry nahi mili` : "");
}

function lessons(list) {
  const out = { karo: [], mat: [], idea: [] };
  const tr = list.filter((r) => r.entered && r.outcome !== "OPEN");
  if (tr.length < 5) { out.idea.push(`Abhi sirf ${tr.length} trade hue hain. 5+ trade hone par pakki seekh dunga.`); return out; }
  const base = countOf(tr);
  // 1) SL chauda karne se kya hota
  const opts = [];
  for (const key of ["x1.5", "x2", "p100", "p150", "p200", "p300"]) {
    const rs = tr.filter((r) => r.v && r.v[key] && r.v[key].o !== "OPEN" && r.v[key].o !== "NOENTRY");
    if (rs.length < tr.length * 0.8) continue;
    const loss = rs.filter((r) => r.v[key].R < 0).length, R = Math.round(rs.reduce((a, r) => a + r.v[key].R, 0) * 10) / 10;
    opts.push({ key, loss, R, n: rs.length });
  }
  const best = opts.filter((o) => o.R > base.R + 0.5 && o.loss < base.loss).sort((a, b) => b.R - a.R)[0];
  const label = (k, pair) => k.startsWith("p") ? `${k.slice(1)} pips` : `${k.slice(1)} guna (abhi se ${k.slice(1)}x chauda)`;
  if (best) out.idea.push(`💡 Agar SL ${label(best.key)} rakhte to: loss ${base.loss} → ${best.loss}, kul ${base.R >= 0 ? "+" : ""}${base.R}R → ${best.R >= 0 ? "+" : ""}${best.R}R. Ise try karo.`);
  else if (opts.length) out.idea.push(`💡 SL chauda karne se is baar fayda nahi hota (abhi wala SL hi theek hai).`);
  // 2) Trailing (1:1 par cost-to-cost) ka fayda ya nuksaan
  const nt = tr.filter((r) => r.v && r.v.notrail && r.v.notrail.o !== "OPEN");
  if (nt.length) {
    const saved = nt.filter((r) => r.R >= 0 && r.v.notrail.R < 0).length;        // trailing ne loss se bachaya
    const missed = nt.filter((r) => r.R === 0 && r.v.notrail.R > 0).length;      // trailing ki wajah se TP chhoot gaya
    const ntR = Math.round(nt.reduce((a, r) => a + r.v.notrail.R, 0) * 10) / 10;
    const tR = Math.round(nt.reduce((a, r) => a + r.R, 0) * 10) / 10;
    const msg = `1:1 par cost-to-cost se ${saved} trade loss se bache, ${missed} trade ka TP chhoot gaya. Trailing ke saath ${tR >= 0 ? "+" : ""}${tR}R, bina trailing ${ntR >= 0 ? "+" : ""}${ntR}R.`;
    if (tR > ntR + 0.5) out.karo.push(msg + " Trailing jaari rakho.");
    else if (ntR > tR + 0.5) out.mat.push(msg + " 1:1 par itni jaldi cost-to-cost mat karo (/trail off ya baad me shift karo).");
    else if (saved || missed) out.idea.push(msg);
  }
  // 3) Trend ke saath / ulta
  const withT = tr.filter((r) => (r.side === "BUY" && r.trend === "UP") || (r.side === "SELL" && r.trend === "DOWN"));
  const against = tr.filter((r) => !withT.includes(r));
  const w1 = countOf(withT), w2 = countOf(against);
  if (against.length >= 3 && w2.R < 0) out.mat.push(`Trend ke ULTA signal mat lo: ${w2.trades} me se ${w2.loss} loss (${w2.R}R).`);
  if (withT.length >= 3 && w1.R > 0) out.karo.push(`Trend ke SAATH wale signal lo: ${w1.trades} me se ${w1.win} win (+${w1.R}R).`);
  // 4) Session
  const ses = {};
  for (const r of tr) (ses[r.session] = ses[r.session] || []).push(r);
  for (const [k, v] of Object.entries(ses)) {
    const s = countOf(v);
    if (v.length >= 3 && s.R < 0 && s.loss > s.win) out.mat.push(`${k} me trade mat lo: ${s.trades} me se ${s.loss} loss (${s.R}R).`);
    if (v.length >= 3 && s.R > 0 && s.win > s.loss) out.karo.push(`${k} sabse achha: ${s.trades} me se ${s.win} win (+${s.R}R).`);
  }
  // 5) Pair
  const prs = {};
  for (const r of tr) (prs[r.pair] = prs[r.pair] || []).push(r);
  for (const [k, v] of Object.entries(prs)) {
    const s = countOf(v);
    if (v.length >= 3 && s.R < -1) out.mat.push(`${k} abhi is indicator ke saath kaam nahi kar raha: ${s.loss}/${s.trades} loss (${s.R}R).`);
  }
  // 6) Rejection candle (signal ki ulti taraf lambi wick)
  const grp = (g) => list.filter((r) => r.shape && r.shape.group === g);
  const big = grp("big"), norm = grp("normal");
  if (big.length >= 3) {
    const sb = countOf(big), sn = countOf(norm);
    const bad = sb.R < sn.R / Math.max(1, sn.trades) * Math.max(1, sb.trades) || sb.loss >= sb.win;
    const txt = `Signal candle par ulti taraf 50%+ wick (rejection) wale ${sb.signals} signal: ${sb.noentry} me entry nahi mili, ${sb.trades} trade → ${sb.win} win, ${sb.loss} loss (${sb.R >= 0 ? "+" : ""}${sb.R}R). Normal candle: ${sn.trades} trade → ${sn.win} win, ${sn.loss} loss (${sn.R >= 0 ? "+" : ""}${sn.R}R).`;
    if (bad) out.mat.push(txt + " Aise rejection wale signal mat lo (/rejskip on se agent unhe bhejna band kar dega).");
    else out.idea.push(txt);
  }
  // 7) Entry timing research (alag section me aata hai - entryResearchText)
  const withR = [];
  if (false) {
    const w = withR.filter((r) => r.entered);
    const by = {};
    for (const r of w) { const k = r.research.toEntry; (by[k] = by[k] || []).push(r); }
    const parts = Object.keys(by).sort().map((k) => { const s = countOf(by[k]); return `${k}${k === "1" ? "st" : k === "2" ? "nd" : "rd"} candle: ${s.trades} trade, ${s.R >= 0 ? "+" : ""}${s.R}R`; });
    if (parts.length) out.idea.push(`Entry kab mili: ${parts.join(" | ")}.`);
    const late = withR.filter((r) => r.research.late && r.research.late.o !== "OPEN");
    if (late.length >= 2) {
      const lw = late.filter((r) => r.research.late.R > 0).length, ll = late.filter((r) => r.research.late.R < 0).length;
      const lR = Math.round(late.reduce((a, r) => a + r.research.late.R, 0) * 10) / 10;
      const txt = `3 candle ke BAAD entry lete to: ${late.length} trade → ${lw} win, ${ll} loss (${lR >= 0 ? "+" : ""}${lR}R).`;
      if (lR < 0) out.mat.push(txt + " Der se aayi entry mat lo."); else out.idea.push(txt);
    }
    const never = withR.filter((r) => r.research.toEntry === null && r.research.done);
    if (never.length >= 2) {
      const avg = Math.round((never.reduce((a, r) => a + r.research.oppR, 0) / never.length) * 10) / 10;
      const sb = never.filter((r) => r.research.slBroke).length;
      out.idea.push(`Jin ${never.length} signal me entry kabhi nahi mili, market average ${avg}R ULTA gaya (${sb} baar SL level ke paar). Matlab entry na mile to wo fake signal tha.`);
    }
  }
  // 8) Entry na milna
  const ne = list.filter((r) => r.outcome === "NOENTRY").length;
  if (ne >= 3 && ne > list.length * 0.4) out.idea.push(`${ne} signal me price entry tak nahi pahuncha. Entry thoda paas rakhne ki soch sakte ho (/entry).`);
  return out;
}

// Sham ki report ke liye: entry kab mili / na mili - seedhi bhasha me
function entryResearchText(list) {
  const R = list.filter((r) => r.research);
  if (R.length < 3) return "";
  const got = R.filter((r) => r.entered);
  const at = (k) => countOf(got.filter((r) => r.research.toEntry === k));
  const late = R.filter((r) => r.research.late && r.research.late.o !== "OPEN");
  const never = R.filter((r) => r.research.toEntry === null && r.research.done);
  const sgn = (x) => (x >= 0 ? "+" : "") + x;
  let t = `\n\n🔎 ENTRY KI JAANCH (${R.length} signal):`;
  const a1 = at(1), a2 = at(2), a3 = at(3);
  t += `\n• Agli hi candle me entry: ${a1.trades} trade → ${a1.win} jeet, ${a1.loss} haar (${sgn(a1.R)}R)`;
  if (a2.trades || a3.trades) t += `\n• 2-3 candle baad entry: ${a2.trades + a3.trades} trade → ${a2.win + a3.win} jeet, ${a2.loss + a3.loss} haar (${sgn(Math.round((a2.R + a3.R) * 10) / 10)}R)`;
  if (late.length) {
    const lw = late.filter((r) => r.research.late.R > 0).length, ll = late.filter((r) => r.research.late.R < 0).length;
    const lR = Math.round(late.reduce((a, r) => a + r.research.late.R, 0) * 10) / 10;
    t += `\n• 3 candle ke BAAD entry lete (jo humne nahi li): ${late.length} trade → ${lw} jeet, ${ll} haar (${sgn(lR)}R)`;
  }
  if (never.length) {
    const avg = Math.round((never.reduce((a, r) => a + r.research.oppR, 0) / never.length) * 10) / 10;
    const sb = never.filter((r) => r.research.slBroke).length;
    t += `\n• Entry kabhi nahi mili: ${never.length} signal → market ulti taraf average ${avg}R gaya, ${sb} baar SL tak`;
  }
  // seedha natija
  const lateR = late.length ? late.reduce((a, r) => a + r.research.late.R, 0) : 0;
  t += `\n👉 Natija: `;
  if (a1.trades >= 3 && a1.R > 0 && (!late.length || lateR < 0)) t += `Entry agli 1-2 candle me mile to hi lo. 3 candle ke baad entry mat lo.`;
  else if (late.length && lateR > 0) t += `Aaj der se aayi entry bhi chali - abhi data kam hai, kuch din aur dekhte hain.`;
  else t += `Abhi data kam hai, kuch din aur dekhte hain.`;
  if (never.length && never.filter((r) => r.research.slBroke).length >= never.length / 2) t += ` Jis signal me entry na mile, use fake maano.`;
  return t;
}

async function buildBookReport(days) {
  const { book = {} } = await chrome.storage.local.get("book");
  const all = Object.values(book);
  const now = new Date();
  let list, title;
  if (days === 1) {
    const today = localDay(now.getTime() / 1000);
    list = all.filter((r) => r.day === today);
    title = `📊 Aaj ki report (${now.toLocaleDateString("en-IN", { day: "numeric", month: "short" })})`;
  } else {
    const from = new Date(now); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - (days - 1));
    list = all.filter((r) => r.t >= from.getTime() / 1000);
    title = `📊 ${days} din ki report (${from.toLocaleDateString("en-IN", { day: "numeric", month: "short" })} - ${now.toLocaleDateString("en-IN", { day: "numeric", month: "short" })})`;
  }
  if (!list.length) return `${title}\nKoi signal nahi mila.`;
  const pairs = {};
  for (const r of list) (pairs[r.pair] = pairs[r.pair] || []).push(r);
  const tot = countOf(list);
  let txt = `${title}\n\n`;
  for (const [p, v] of Object.entries(pairs).sort((a, b) => countOf(b[1]).trades - countOf(a[1]).trades)) txt += line(p, countOf(v)) + "\n";
  txt += `\n📌 KUL: ${tot.trades} trade → ✅ ${tot.win} win, ❌ ${tot.loss} loss${tot.be ? `, 🟰 ${tot.be} cost-to-cost` : ""} | ${tot.R >= 0 ? "+" : ""}${tot.R}R`;
  if (tot.trades) txt += ` | win rate ${Math.round((tot.win * 100) / tot.trades)}%`;
  if (tot.open) txt += `\n⏳ Abhi chal rahe: ${tot.open}`;
  if (tot.noentry) txt += `\n❌ Entry nahi mili: ${tot.noentry} signal`;
  const L = lessons(list);
  txt += `\n\n🧠 MAINE SEEKHA:`;
  if (L.karo.length) txt += `\n✅ KARO:\n${L.karo.map((x) => "• " + x).join("\n")}`;
  if (L.mat.length) txt += `\n❌ MAT KARO:\n${L.mat.map((x) => "• " + x).join("\n")}`;
  if (L.idea.length) txt += `\n${L.idea.map((x) => "• " + x).join("\n")}`;
  txt += entryResearchText(list);
  try {
    const done = list.filter((t) => t.lineNear !== undefined && t.entered && ["TP", "SL", "BE", "TRAIL"].includes(t.outcome));
    const sm = (a) => `${a.length} trade, ${a.filter((t) => t.R > 0).length} win, ${a.filter((t) => t.R < 0).length} loss, ${(a.reduce((s, t) => s + t.R, 0)).toFixed(1)}R`;
    if (done.length >= 4) {
      txt += `\n📏 S/R LINE KE PAAS ENTRY\n• Line paas thi: ${sm(done.filter((t) => t.lineNear))}\n• Line door thi: ${sm(done.filter((t) => !t.lineNear))}\n• Signal candle ne line cross ki: ${sm(done.filter((t) => t.crossed))}\n`;
    }
  } catch (e) { /* ignore */ }
  txt += `\n\n(R = jitna risk liya uska guna. 1R = ek SL jitna. Trades aapke niyam + trailing SL se gine gaye hain.)`;
  return txt;
}
