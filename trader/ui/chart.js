"use strict";
/* Chart: TradingView jaisa pan / zoom / axis kheenchna + drawing tools. app.js ke baad load hota hai. */
const TVC = { up: "#089981", dn: "#f23645" }, PR = 72, PB = 26;
const V = { bw: 8, r: 4, follow: 1, auto: 1, lo: null, hi: null, last: null, gT: 0, gKey: "", mx: null, my: null, act: null, bars: 500, lastT: 0 };
let G = null, IND = 1, FCS = 1, MAG = 1; try { IND = localStorage.st_ind !== "0"; FCS = localStorage.st_fc !== "0"; MAG = localStorage.st_mag !== "0"; } catch (e) { /* - */ }
const keep = (k, v) => { try { localStorage["st_" + k] = v ? "1" : "0"; } catch (e) { /* - */ } };
function resetView() { Object.assign(V, { bw: 8, follow: 1, auto: 1, lo: null, hi: null }); }

/* naya data aaya: agar aap peeche dekh rahe ho to chart apni jagah tika rahe */
function chartData(c, fresh) {
  const k = c.fc ? `${c.pair}|${c.tf}|${c.fc.t}` : ""; if (k !== V.gKey) { V.gKey = k; V.gT = performance.now(); }
  if (fresh) { resetView(); V.last = null; V.lastT = 0; DR.load(c.pair); }
  const n = c.k.length; if (n && V.lastT && !V.follow) { let add = 0; for (let i = n - 1; i >= 0 && c.k[i][0] > V.lastT; i--) add++; V.r -= add; } if (n) V.lastT = c.k[n - 1][0];
}
/* samay <-> candle number */
const tOf = (i) => { const K = CH.k, n = K.length, j = Math.round(i); return j < 0 ? K[0][0] + j * CH.step : j >= n ? K[n - 1][0] + (j - n + 1) * CH.step : K[j][0]; };
const iOf = (t) => { const K = CH.k, n = K.length; if (t < K[0][0]) return Math.round((t - K[0][0]) / CH.step); if (t >= K[n - 1][0]) return n - 1 + Math.floor((t - K[n - 1][0]) / CH.step + 1e-6); let a = 0, b = n - 1; while (a < b) { const m = (a + b + 1) >> 1; K[m][0] <= t ? (a = m) : (b = m - 1); } return a; };
const TZ = -new Date().getTimezoneOffset() * 60, NICE = [300, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400, 172800, 345600, 604800, 1209600, 2592000, 7776000];
const day = (t) => new Date(t * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

function chart(dt, T) {
  const cv = $("#chart"); if (!CH || !CH.k.length) return;
  const [x, w, h] = fit(cv), K = CH.k, n = K.length, W = w - PR, H = h - PB, f = FCS ? CH.fc : null, fl = f ? f.candles.length : 0, last = K[n - 1];
  if (V.follow) V.r = fl + 3;
  const R = n - 1 + V.r, bw = V.bw, X = (i) => W - (R - i) * bw, I_ = (p) => R - (W - p) / bw;
  const start = Math.max(0, Math.floor(I_(0))), end = Math.min(n, Math.ceil(R) + 1), vis = start < end;
  if (start < 40 && n >= V.bars && V.bars < 3000 && !V.busy) { V.bars += 500; V.busy = 1; pullChart().finally(() => setTimeout(() => (V.busy = 0), 800)); }
  V.last = V.last == null || Math.abs(V.last / last[4] - 1) > .02 || calm() ? last[4] : V.last + (last[4] - V.last) * Math.min(1, dt / 160);
  const ghosts = f && R > n - 1, lines = tline();
  if (V.auto && vis) {
    let lo = Infinity, hi = -Infinity; for (let i = start; i < end; i++) { if (K[i][3] < lo) lo = K[i][3]; if (K[i][2] > hi) hi = K[i][2]; }
    const sp = hi - lo; if (ghosts) for (const g of f.candles) { lo = Math.min(lo, Math.max(g.lo, lo - sp * .3)); hi = Math.max(hi, Math.min(g.hi, hi + sp * .3)); }
    for (const l of lines) if (l.v > lo - sp * .8 && l.v < hi + sp * .8) { lo = Math.min(lo, l.v); hi = Math.max(hi, l.v); }
    const pad = (hi - lo) * .08 || hi * .001; lo -= pad; hi += pad;
    const e = calm() || V.lo == null || Math.abs((V.lo - lo) / (hi - lo)) > 3 ? 1 : Math.min(1, dt / 110); V.lo = V.lo == null ? lo : V.lo + (lo - V.lo) * e; V.hi = V.hi == null ? hi : V.hi + (hi - V.hi) * e;
  }
  if (V.lo == null) return;
  const y = (p) => H - (p - V.lo) / (V.hi - V.lo) * H, inv = (q) => V.lo + (H - q) / H * (V.hi - V.lo);
  G = { X, y, inv, I: I_, start, end, bw, W, H, lines, n };
  x.clearRect(0, 0, w, h); x.textBaseline = "middle";
  /* grid + axis */
  const raw = (V.hi - V.lo) / Math.max(3, H / 62), mg = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((q) => q * mg).find((q) => q >= raw), dd = Math.max(dig(last[4]), Math.min(8, Math.ceil(-Math.log10(step) + .01)));
  x.font = `15px ${F}`; x.textAlign = "left";
  for (let p = Math.ceil(V.lo / step) * step; p < V.hi; p += step) { const q = Math.round(y(p)); x.fillStyle = "#0d2532"; x.fillRect(0, q, W, 1); x.fillStyle = C.mist; x.fillText(Number(p).toLocaleString("en-IN", { minimumFractionDigits: dd, maximumFractionDigits: dd }), W + 9, q); }
  const ts = NICE.find((s) => s >= CH.step && s / CH.step * bw >= 78) || NICE[NICE.length - 1]; x.textAlign = "center"; let lx = -99;
  for (let i = Math.floor(I_(0)); i <= R + 1; i++) { const t = tOf(i), loc = t + TZ, q = X(i), nd = Math.floor(loc / 86400) !== Math.floor((tOf(i - 1) + TZ) / 86400); if (!(loc % ts === 0 || (nd && ts < 86400)) || q > W - 14 || q < 16 || q - lx < 46) continue; lx = q; x.fillStyle = "#0d2532"; x.fillRect(Math.round(q), 0, 1, H); x.fillStyle = nd ? C.foam : C.mist; x.font = `${nd ? "600 " : ""}15px ${F}`; x.fillText(nd || ts >= 86400 ? day(t) : hm(t), q, H + 14); }
  x.save(); x.beginPath(); x.rect(0, 0, W, H); x.clip();
  x.textAlign = "left"; x.font = "13.5px Sofia";
  for (const [v, nm] of [[CH.pdh, "Kal ka high"], [CH.pdl, "Kal ka low"]]) if (v && v > V.lo && v < V.hi) { const q = y(v); x.strokeStyle = alpha(C.mist, .5); x.lineWidth = 1; x.setLineDash([2, 5]); x.beginPath(); x.moveTo(0, q); x.lineTo(W, q); x.stroke(); x.setLineDash([]); x.fillStyle = C.mist; x.fillText(nm, W * .3, q < 42 ? Math.max(q + 11, 34) : q - 9); }
  DR.paint(x, 0);
  /* candles: TradingView wale hare aur laal */
  const cw = Math.max(1, Math.round(bw * .76) - (Math.round(bw * .76) % 2 ? 0 : 1)), half = (cw - 1) / 2;
  const candle = (cx, o, hh, ll, cc, g) => { const col = g ? C.ghost : cc >= o ? TVC.up : TVC.dn, m = Math.round(cx), t = Math.round(y(Math.max(o, cc))), b = Math.max(Math.round(y(Math.min(o, cc))), t + 1); x.fillStyle = col; const yh = Math.round(y(hh)), yl = Math.round(y(ll)); if (g) { x.strokeStyle = col; x.lineWidth = 1.2; x.setLineDash([3, 2.5]); x.beginPath(); x.moveTo(m + .5, yh); x.lineTo(m + .5, yl); x.stroke(); x.setLineDash([]); } else x.fillRect(m, yh, 1, Math.max(1, yl - yh)); if (cw > 1) x.fillRect(m - half, t, cw, b - t); };
  for (let i = start; i < end; i++) { const b = K[i], lv = i === n - 1, cc = lv ? V.last : b[4]; candle(X(i), b[1], Math.max(b[2], cc), Math.min(b[3], cc), cc); }
  /* 9/21 EMA */
  const D = CH.ind, bx = [];
  if (D && IND) {
    const sh = n - D.f.length;
    for (const [a, z, v, d] of D.line) { const p = iOf(a), q = iOf(z); if (q < start || p > end) continue; x.strokeStyle = d > 0 ? TVC.up : TVC.dn; x.lineWidth = 1.5; x.beginPath(); x.moveTo(X(p), y(v)); x.lineTo(X(q), y(v)); x.stroke(); }
    for (const [arr, col] of [[D.s, "#ff9800"], [D.f, "#2f7bff"]]) { x.strokeStyle = col; x.lineWidth = 1.8; x.lineJoin = "round"; x.beginPath(); let st = 0; for (let i = Math.max(start - 1, sh); i < end; i++) { const q = y(arr[i - sh]); st++ ? x.lineTo(X(i), q) : x.moveTo(X(i), q); } x.stroke(); }
    const s4 = Math.max(3, Math.min(5.5, bw * .5)), at = (i, d) => (d > 0 ? y(K[i][3]) + 12 : y(K[i][2]) - 12);
    for (const [t, d] of D.x) { const i = iOf(t); if (i < start || i >= end) continue; const q = at(i, d), p = X(i); x.strokeStyle = d > 0 ? "#4caf50" : TVC.dn; x.lineWidth = 1.8; x.beginPath(); x.moveTo(p - s4, q - s4); x.lineTo(p + s4, q + s4); x.moveTo(p + s4, q - s4); x.lineTo(p - s4, q + s4); x.stroke(); }
    for (const [t, d] of D.tri) { const i = iOf(t); if (i < start || i >= end) continue; const q = at(i, d), p = X(i); x.fillStyle = d > 0 ? "#4caf50" : TVC.dn; x.beginPath(); x.moveTo(p, q - d * s4); x.lineTo(p - s4, q + d * s4); x.lineTo(p + s4, q + d * s4); x.fill(); }
    for (const [t, d] of D.box) { const i = iOf(t); if (i >= start && i < end) bx.push([i, d]); }
  }
  /* future candles */
  if (ghosts) {
    const age = (T - V.gT) / 1000, bs = iOf(f.t), dl = bs === n - 2 ? V.last - f.candles[0].c : 0, A = (i) => (calm() ? 1 : Math.max(0, Math.min(1, (age - i * .13) / .4))), P = f.candles.map((g, i) => [bs + 1 + i, g, A(i)]).filter((q) => q[0] >= n);
    x.beginPath(); x.moveTo(X(Math.max(bs, n - 1)), y(V.last)); for (const [i, g, a] of P) x.lineTo(X(i), y(V.last + (g.hi + dl - V.last) * a)); for (const [i, g, a] of [...P].reverse()) x.lineTo(X(i), y(V.last + (g.lo + dl - V.last) * a)); x.closePath(); x.fillStyle = alpha(C.ghost, .09); x.fill();
    x.globalAlpha = calm() ? .8 : .68 + .22 * Math.sin(T / 700); for (const [i, g, a] of P) if (a > 0) { const m = (v) => g.o + (v - g.o) * a + dl; candle(X(i), g.o + dl, m(g.h), m(g.l), m(g.c), 1); } x.globalAlpha = 1;
    if (P.length) { x.fillStyle = C.ghost; x.font = "14px Sofia"; x.textAlign = "right"; x.fillText("andaza", X(P[P.length - 1][0]) + 6, Math.max(14, y(P[P.length - 1][1].hi + dl) - 10)); }
  }
  for (const [i, d] of bx) { x.font = "600 12.5px Sofia"; x.textAlign = "center"; const s = d > 0 ? "BUY" : "SELL", w2 = x.measureText(s).width + 12, q = d > 0 ? y(K[i][3]) + 20 : y(K[i][2]) - 38; x.fillStyle = d > 0 ? "#4caf50" : TVC.dn; x.beginPath(); x.roundRect(X(i) - w2 / 2, q, w2, 18, 3); x.fill(); x.fillStyle = "#fff"; x.fillText(s, X(i), q + 9.5); }
  /* agent ke trade */
  x.textAlign = "center";
  for (const t of CH.trades) { if (t.t < K[0][0] || (!t.taken && t.kind === "tri")) continue; const i = iOf(t.t); if (i < start || i >= end) continue; const buy = t.side === "BUY", q = buy ? y(K[i][3]) + 13 : y(K[i][2]) - 13; x.fillStyle = t.taken ? (buy ? TVC.up : TVC.dn) : alpha(C.mist, .6); x.beginPath(); x.arc(X(i), q, 4.5, 0, 7); x.fill(); if (t.taken) { x.strokeStyle = C.foam; x.lineWidth = 1.2; x.stroke(); } if (t.status === "CLOSED" && t.taken && bw > 5) { x.font = `15px ${F}`; x.fillStyle = C.foam; x.fillText(sg(t.R, 1), X(i), q + (buy ? 15 : -15)); } }
  DR.paint(x, 1);
  x.restore();
  /* trade ki line (ticket wali kheenchi ja sakti hai) */
  const used = []; for (const l of lines) { const q = y(l.v); if (q < 0 || q > H) continue; x.strokeStyle = l.c; x.lineWidth = V.act && V.act.k && V.act.k === l.k ? 2.5 : 1.3; x.setLineDash(l.k ? [7, 4] : []); x.beginPath(); x.moveTo(0, q); x.lineTo(W, q); x.stroke(); x.setLineDash([]); x.font = `600 15px ${F}`; x.textAlign = "left"; x.fillStyle = l.c; const tw = x.measureText(l.n).width + 14; let lx0 = q < 30 ? 330 : 10; for (const u of used) if (Math.abs(u[0] - q) < 21) lx0 = Math.max(lx0, u[1]); used.push([q, lx0 + tw + 4]); x.fillRect(lx0, q - 10, tw, 20); x.fillStyle = C.deep; x.fillText(l.n, lx0 + 7, q + .5); }
  /* abhi ka price */
  const tag = (q, s, bg, fg) => { x.fillStyle = bg; x.fillRect(W, q - 11, PR, 22); x.fillStyle = fg; x.textAlign = "left"; x.font = `600 15px ${F}`; x.fillText(s, W + 9, q + .5); };
  const ly = Math.max(11, Math.min(H - 11, y(V.last))), col = last[4] >= last[1] ? TVC.up : TVC.dn;
  x.strokeStyle = alpha(col, .7); x.lineWidth = 1; x.setLineDash([1, 3]); x.beginPath(); x.moveTo(0, ly); x.lineTo(W, ly); x.stroke(); x.setLineDash([]); tag(ly, px(V.last), col, "#fff");
  if (R > n - 1 && !calm()) { const pu = T % 1800 / 1800; x.strokeStyle = alpha(col, 1 - pu); x.lineWidth = 1.5; x.beginPath(); x.arc(X(n - 1), y(V.last), 3 + pu * 13, 0, 7); x.stroke(); }
  for (const q of DR.tags()) if (q.v > V.lo && q.v < V.hi) tag(y(q.v), px(q.v), q.c, "#fff");
  /* crosshair + upar OHLC */
  let i = n - 1, g = null;
  if (V.mx != null && V.mx < W && V.my < H && !(V.act && V.act.m === "pan")) {
    i = Math.round(I_(V.mx)); const cx = Math.round(X(i)) + .5; x.strokeStyle = alpha(C.mist, .6); x.lineWidth = 1; x.setLineDash([4, 4]); x.beginPath(); x.moveTo(0, V.my); x.lineTo(W, V.my); x.moveTo(cx, 0); x.lineTo(cx, H); x.stroke(); x.setLineDash([]);
    tag(V.my, px(inv(V.my)), C.reef, C.foam); const s = CH.step >= 86400 ? day(tOf(i)) : `${day(tOf(i))}  ${hm(tOf(i))}`; x.font = `600 15px ${F}`; const tw = x.measureText(s).width + 16, tx = Math.max(tw / 2, Math.min(W - tw / 2, cx)); x.fillStyle = C.reef; x.fillRect(tx - tw / 2, H + 2, tw, PB - 4); x.fillStyle = C.foam; x.textAlign = "center"; x.fillText(s, tx, H + 14);
    if (i >= n && f) g = f.candles[i - iOf(f.t) - 1];
  }
  const b = g ? [g.t, g.o, g.h, g.l, g.c] : K[Math.max(0, Math.min(n - 1, i))], ch = b[4] - b[1], k1 = [b.join(), !!g].join(); if (k1 !== V.leg) { V.leg = k1; const cc = ch >= 0 ? "up" : "dn"; $("#cleg").innerHTML = `${g ? '<b class="gh">Andaza</b> ' : ""}<span>O <b class="${cc}">${px(b[1])}</b></span> <span>H <b class="${cc}">${px(b[2])}</b></span> <span>L <b class="${cc}">${px(b[3])}</b></span> <span>C <b class="${cc}">${px(b[4])}</b></span> <b class="${cc}">${sg(ch, dig(b[4]))} (${sg(ch / b[1] * 100)}%)</b>`; }
  $("#cauto").classList.toggle("on", !!V.auto); $("#cnow").hidden = !!V.follow;
}
function tline() {
  const o = []; if (!S) return o;
  for (const t of S.open.filter((t) => t.pair === pair).slice(0, 3)) o.push({ v: t.entry, n: `${t.side} entry`, c: C.foam }, { v: t.sl, n: t.tp == null && t.sl !== t.sl0 ? "SL (peeche chal raha)" : t.be ? "SL (entry par)" : "SL", c: TVC.dn }, ...(t.tp == null ? [] : [{ v: t.tp, n: "Target", c: TVC.up }]));
  if (CH?.don && !o.length && !CH.don.done && CH.don.ok !== false) { if (CH.don.dir >= 0) o.push({ v: CH.don.hi, n: "BUY breakout", c: TVC.up }); if (CH.don.dir <= 0) o.push({ v: CH.don.lo, n: "SELL breakout", c: TVC.dn }); }
  if (TK.on) { const a = +$("#tsl").value, b = +$("#ttp").value; if (a) o.push({ k: "sl", v: a, n: "SL kheencho", c: TVC.dn }); if (b) o.push({ k: "tp", v: b, n: "Target kheencho", c: TVC.up }); }
  return o;
}

/* ============ drawing tools ============ */
const TOOLS = [
  ["cur", "Cursor: chunno aur kheencho (Esc)", "M5 3l5 14 2.2-5.8L18 9z", 0],
  ["trend", "Trend line (Alt+T)", "M4 16L16 4M4 16m-1.6 0a1.6 1.6 0 103.2 0 1.6 1.6 0 10-3.2 0M16 4m-1.6 0a1.6 1.6 0 103.2 0 1.6 1.6 0 10-3.2 0", 2],
  ["ray", "Ray: ek taraf lambi line", "M4 15m-1.6 0a1.6 1.6 0 103.2 0 1.6 1.6 0 10-3.2 0M5 14L18 4", 2],
  ["hline", "Horizontal line: support / resistance (Alt+H)", "M2 10H18M10 10m-1.7 0a1.7 1.7 0 103.4 0 1.7 1.7 0 10-3.4 0", 1],
  ["vline", "Vertical line: samay par nishaan (Alt+V)", "M10 2V18M10 10m-1.7 0a1.7 1.7 0 103.4 0 1.7 1.7 0 10-3.4 0", 1],
  ["chan", "Parallel channel", "M3 13L14 4M6 17L17 8", 3],
  ["rect", "Zone / rectangle", "M3 5H17V15H3z", 2],
  ["fib", "Fib retracement (Alt+F)", "M3 4H17M3 8H17M3 12H17M3 16H17", 2],
  ["long", "Long position: entry, SL, target", "M3 4H17V11H3zM3 11H17V16H3zM10 9V5.5M8.4 7L10 5.4 11.6 7", 1],
  ["short", "Short position: entry, SL, target", "M3 4H17V9H3zM3 9H17V16H3zM10 11V14.5M8.4 13L10 14.6 11.6 13", 1],
  ["brush", "Brush: haath se banao", "M3 16c3 1 4-2 6-5s4-7 8-7", -1],
  ["text", "Text likho", "M4 5H16M10 5V16", 1],
  ["ruler", "Naapo: kitne point, %, candle", "M3 13L13 3 17 7 7 17zM6 10l2 2M9 7l2 2", 2]];
const FIB = [[0, "#8fb0b8"], [.236, "#f23645"], [.382, "#ff9800"], [.5, "#4caf50"], [.618, "#089981"], [.786, "#2f7bff"], [1, "#8fb0b8"]], COLS = ["#2f7bff", "#f23645", "#089981", "#ff9800", "#b37bff", "#e4f0ee"];
const DR = {
  tool: "cur", items: [], sel: null, tmp: null, undo: [], pair: null, hide: 0,
  async load(p) { DR.items = []; DR.sel = DR.tmp = null; DR.undo = []; DR.pair = p; DR.bar(); try { const r = await api("draw?pair=" + encodeURIComponent(p)); if (DR.pair === p) DR.items = r.items; } catch (e) { /* agli baar */ } },
  save() { clearTimeout(DR.st); const p = DR.pair, it = DR.items; DR.st = setTimeout(() => api("draw", { pair: p, items: it }).catch((e) => toast("Marking save nahi hui: " + e.message, 1)), 350); },
  snap() { DR.undo.push(JSON.stringify(DR.items)); if (DR.undo.length > 60) DR.undo.shift(); },
  back() { const u = DR.undo.pop(); if (!u) return; DR.items = JSON.parse(u); DR.sel = null; DR.bar(); DR.save(); },
  pick(t) { DR.tool = t; DR.tmp = null; $$("#tools [data-t]").forEach((b) => b.classList.toggle("on", b.dataset.t === t)); if (t !== "cur") { DR.sel = null; DR.bar(); } },
  del(d) { DR.snap(); DR.items = DR.items.filter((q) => q !== d); DR.sel = null; DR.bar(); DR.save(); },
  /* price ko candle ke O/H/L/C par chipkao */
  pt() { const i = Math.round(G.I(V.mx)); let v = G.inv(V.my); if (MAG && i >= 0 && i < G.n) { let bd = 11; for (const q of CH.k[i].slice(1, 5)) { const e = Math.abs(G.y(q) - V.my); if (e < bd) { bd = e; v = q; } } } return { t: tOf(i), v }; },
  xy(p) { return [G.X(iOf(p.t)), G.y(p.v)]; },
  atr() { const k = CH.k, n = k.length, m = Math.min(14, n); let a = 0; for (let i = n - m; i < n; i++) a += k[i][2] - k[i][3]; return a / m; },
  done() { const d = DR.tmp; DR.tmp = null; if (d.type === "ruler") { DR.rule = d; DR.pick("cur"); return; } DR.snap(); DR.items = DR.items.concat(d); DR.sel = d; DR.pick("cur"); DR.sel = d; DR.bar(); DR.save(); },
  down() {
    const T = TOOLS.find((q) => q[0] === DR.tool), p = DR.pt(); DR.rule = null;
    if (DR.tmp) { if (DR.tmp.p.length >= T[3]) DR.done(); else DR.tmp.p.push({ ...p }); return; }
    const d = { id: Math.random().toString(36).slice(2, 9), type: DR.tool, p: [p], c: DR.tool === "rect" ? COLS[4] : COLS[0], w: 2 };
    if (d.type === "long" || d.type === "short") { const s = d.type === "long" ? 1 : -1, a = Math.max(DR.atr() * 2, p.v * (S?.pairs.find((q) => q.p === pair)?.cost || .14) / 100 / .3), e = iOf(p.t); d.p = [p, { t: tOf(e + Math.max(12, Math.round(110 / V.bw))), v: p.v + s * a * 2 }, { t: p.t, v: p.v - s * a }]; DR.tmp = d; DR.done(); }
    else if (d.type === "hline" || d.type === "vline") { DR.tmp = d; DR.done(); }
    else if (d.type === "text") { DR.ask(d); }
    else if (d.type === "brush") { DR.tmp = d; }
    else { d.p.push({ ...p }); DR.tmp = d; DR.from = [V.mx, V.my]; }
  },
  move() { const d = DR.tmp; if (!d) return; const p = DR.pt(); if (d.type === "brush") { if (V.act) { const l = DR.xy(d.p[d.p.length - 1]); if (Math.hypot(l[0] - V.mx, l[1] - V.my) > 4 && d.p.length < 400) d.p.push({ t: tOf(G.I(V.mx)), v: G.inv(V.my) }); } } else d.p[d.p.length - 1] = p; },
  up() { const d = DR.tmp; if (!d) return; if (d.type === "brush") { d.p.length > 1 ? DR.done() : (DR.tmp = null); return; } if (d.p.length === 2 && DR.from && Math.hypot(DR.from[0] - V.mx, DR.from[1] - V.my) > 7) { DR.from = null; if (d.type === "chan") d.p.push({ ...DR.pt() }); else DR.done(); } },
  ask(d) { const i = $("#dtext"), [a, b] = DR.xy(d.p[0]); i.hidden = false; i.value = d.txt || ""; i.style.left = a + 52 + "px"; i.style.top = b - 16 + "px"; setTimeout(() => i.focus(), 0); let fin = 0; const ok = () => { if (fin) return; fin = 1; i.hidden = true; const v = i.value.trim().slice(0, 120); if (d.old) { if (v) { DR.snap(); d.txt = v; DR.save(); } delete d.old; } else if (v) { d.txt = v; DR.tmp = d; DR.done(); } else DR.pick("cur"); }; i.onblur = ok; i.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") ok(); if (e.key === "Escape") { i.value = ""; ok(); } }; },
  /* kheenchne wale bindu */
  hand(d) { const p = d.p; if (d.type === "long" || d.type === "short") return [[p[0].t, p[0].v], [p[0].t, p[1].v], [p[0].t, p[2].v], [p[1].t, p[0].v]].map((q) => DR.xy({ t: q[0], v: q[1] })); if (d.type === "hline") return [[G.W * .5, G.y(p[0].v)]]; if (d.type === "vline") return [[G.X(iOf(p[0].t)), G.H * .5]]; if (d.type === "brush" || d.type === "text") return []; if (d.type === "rect") { const [a, b] = DR.xy(p[0]), [e, f] = DR.xy(p[1]); return [[a, b], [e, f], [a, f], [e, b]]; } return p.map(DR.xy); },
  segs(d) { const p = d.p.map(DR.xy), far = ([a, b], [e, f]) => { const m = e - a || .001, k = (e >= a ? 4000 : -4000) / Math.abs(m); return [a + m * k, b + (f - b) * k]; };
    switch (d.type) { case "hline": return [[[0, p[0][1]], [G.W, p[0][1]]]]; case "vline": return [[[p[0][0], 0], [p[0][0], G.H]]]; case "ray": return [[p[0], far(p[0], p[1])]]; case "chan": { const o = p[2] ? p[2][1] - (p[0][1] + (p[1][1] - p[0][1]) * ((p[2][0] - p[0][0]) / (p[1][0] - p[0][0] || 1))) : 0; return [[p[0], p[1]], [[p[0][0], p[0][1] + o], [p[1][0], p[1][1] + o]]]; } case "brush": return p.slice(1).map((q, i) => [p[i], q]); case "fib": return FIB.map(([l]) => { const q = G.y(d.p[1].v + (d.p[0].v - d.p[1].v) * l), a = Math.min(p[0][0], p[1][0]), b = Math.max(p[0][0], p[1][0]); return [[a, q], [Math.max(b, a + 60), q]]; }); case "rect": return [[p[0], [p[1][0], p[0][1]]], [[p[1][0], p[0][1]], p[1]], [p[1], [p[0][0], p[1][1]]], [[p[0][0], p[1][1]], p[0]]]; default: return p[1] ? [[p[0], p[1]]] : []; } },
  hit() { if (DR.hide) return null; const X = V.mx, Y = V.my, near = ([a, b], [e, f]) => { const L = (e - a) ** 2 + (f - b) ** 2 || 1, u = Math.max(0, Math.min(1, ((X - a) * (e - a) + (Y - b) * (f - b)) / L)); return Math.hypot(a + u * (e - a) - X, b + u * (f - b) - Y); };
    if (DR.sel) { const i = DR.hand(DR.sel).findIndex(([a, b]) => Math.hypot(a - X, b - Y) < 9); if (i >= 0) return { d: DR.sel, h: i }; }
    for (const d of [...DR.items].reverse()) { if (d.type === "long" || d.type === "short") { const a = G.X(iOf(d.p[0].t)), b = G.X(iOf(d.p[1].t)), q = [G.y(d.p[1].v), G.y(d.p[2].v)]; if (X >= a - 4 && X <= b + 4 && Y >= Math.min(...q) - 4 && Y <= Math.max(...q) + 4) return { d, h: -1 }; continue; } if (d.type === "text") { const [a, b] = DR.xy(d.p[0]); if (X >= a - 6 && X <= a + (d._w || 40) + 6 && Math.abs(Y - b) < 14) return { d, h: -1 }; continue; } if (DR.segs(d).some(([a, b]) => near(a, b) < 7)) return { d, h: -1 }; } return null; },
  drag(a) { const d = a.d, p = d.p, o = a.o, q = DR.pt();
    if (a.h < 0) { const di = Math.round(G.I(V.mx)) - a.i, dv = G.inv(V.my) - a.v; o.forEach((z, i) => (p[i] = { t: tOf(iOf(z.t) + di), v: z.v + dv })); return; }
    if (d.type === "long" || d.type === "short") { const s = d.type === "long" ? 1 : -1, m = p[0].v * 1e-5; if (a.h === 0) { if ((q.v - p[2].v) * s > m && (p[1].v - q.v) * s > m) p[0].v = q.v; const i = iOf(q.t); if (i < iOf(p[1].t) - 1) p[0].t = p[2].t = q.t; } else if (a.h === 1) { if ((q.v - p[0].v) * s > m) p[1].v = q.v; } else if (a.h === 2) { if ((p[0].v - q.v) * s > m) p[2].v = q.v; } else if (iOf(q.t) > iOf(p[0].t) + 1) p[1].t = q.t; }
    else if (d.type === "rect") { if (a.h === 0) p[0] = q; else if (a.h === 1) p[1] = q; else if (a.h === 2) { p[0] = { t: q.t, v: p[0].v }; p[1] = { t: p[1].t, v: q.v }; } else { p[0] = { t: p[0].t, v: q.v }; p[1] = { t: q.t, v: p[1].v }; } }
    else p[a.h] = q; },
  tags() { return DR.hide ? [] : DR.items.filter((d) => d.type === "hline").map((d) => ({ v: d.p[0].v, c: d.c === "#e4f0ee" ? C.reef : d.c })); },
  /* layer 0: candle ke peeche (zone), 1: candle ke aage */
  paint(x, layer) {
    if (DR.hide) return; const all = DR.items.concat(DR.tmp ? [DR.tmp] : [], DR.rule ? [DR.rule] : []);
    for (const d of all) {
      const p = d.p.map(DR.xy), on = d === DR.sel, line = () => { x.strokeStyle = d.c; x.lineWidth = d.w + (on ? .6 : 0); x.lineCap = x.lineJoin = "round"; x.beginPath(); for (const [a, b] of DR.segs(d)) { x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); } x.stroke(); };
      if (d.type === "long" || d.type === "short") {
        const a = p[0][0], w = p[1][0] - a, e = p[0][1], t = p[1][1], s = G.y(d.p[2].v); if (!layer) { x.fillStyle = alpha(TVC.up, .2); x.fillRect(a, Math.min(e, t), w, Math.abs(t - e)); x.fillStyle = alpha(TVC.dn, .2); x.fillRect(a, Math.min(e, s), w, Math.abs(s - e)); continue; }
        x.strokeStyle = C.mist; x.lineWidth = 1; x.beginPath(); x.moveTo(a, e); x.lineTo(a + w, e); x.stroke();
        const E = d.p[0].v, rk = Math.abs(E - d.p[2].v), rw = Math.abs(d.p[1].v - E), c = (S?.pairs.find((q) => q.p === pair)?.cost || .14) / 100 * E, lab = (q, s1, bg, up) => { x.font = `600 14.5px ${F}`; x.textAlign = "center"; const tw = x.measureText(s1).width + 14; x.fillStyle = bg; x.beginPath(); x.roundRect(a + w / 2 - tw / 2, q + (up ? -24 : 4), tw, 20, 3); x.fill(); x.fillStyle = "#fff"; x.fillText(s1, a + w / 2, q + (up ? -13.5 : 14.5)); };
        const up = d.type === "long"; lab(t, `Target ${px(d.p[1].v)} (${(rw / E * 100).toFixed(2)}%)`, TVC.up, up); lab(s, `SL ${px(d.p[2].v)} (${(rk / E * 100).toFixed(2)}%)`, TVC.dn, !up); if (on || w > 90) { x.font = `600 14.5px ${F}`; x.textAlign = "center"; x.fillStyle = C.foam; x.fillText(`1:${(rw / rk).toFixed(1)}, fees ke baad 1:${Math.max(0, (rw - c) / (rk + c)).toFixed(1)}`, a + w / 2, e + (up ? 12 : -11)); }
      } else if (d.type === "rect") { const a = Math.min(p[0][0], p[1][0]), b = Math.min(p[0][1], p[1][1]); if (!layer) { x.fillStyle = alpha(d.c, .16); x.fillRect(a, b, Math.abs(p[1][0] - p[0][0]), Math.abs(p[1][1] - p[0][1])); } else { x.strokeStyle = alpha(d.c, .8); x.lineWidth = d.w * .6; x.strokeRect(a, b, Math.abs(p[1][0] - p[0][0]), Math.abs(p[1][1] - p[0][1])); } }
      else if (d.type === "chan") { const q = DR.segs(d); if (!layer) { x.fillStyle = alpha(d.c, .1); x.beginPath(); x.moveTo(...q[0][0]); x.lineTo(...q[0][1]); x.lineTo(...q[1][1]); x.lineTo(...q[1][0]); x.fill(); } else line(); }
      else if (d.type === "fib") { if (!layer) continue; const q = DR.segs(d); FIB.forEach(([l, col], i) => { x.strokeStyle = col; x.lineWidth = 1.2; x.beginPath(); x.moveTo(...q[i][0]); x.lineTo(...q[i][1]); x.stroke(); x.fillStyle = col; x.font = `14.5px ${F}`; x.textAlign = "right"; x.fillText(`${l} (${px(d.p[1].v + (d.p[0].v - d.p[1].v) * l)})`, q[i][0][0] - 6, q[i][0][1]); }); x.strokeStyle = alpha(C.mist, .6); x.setLineDash([3, 4]); x.beginPath(); x.moveTo(...p[0]); x.lineTo(...p[1]); x.stroke(); x.setLineDash([]); }
      else if (d.type === "text") { if (!layer) continue; x.font = `600 ${13 + d.w * 1.5}px Sofia`; x.textAlign = "left"; d._w = x.measureText(d.txt || "").width; x.fillStyle = d.c; x.fillText(d.txt || "", p[0][0], p[0][1]); if (on) { x.strokeStyle = alpha(d.c, .6); x.lineWidth = 1; x.strokeRect(p[0][0] - 6, p[0][1] - 13, d._w + 12, 26); } }
      else if (d.type === "ruler") { const dv = d.p[1].v - d.p[0].v, u = dv >= 0, c = u ? "#2f7bff" : TVC.dn, a = Math.min(p[0][0], p[1][0]), b = Math.min(p[0][1], p[1][1]), w = Math.abs(p[1][0] - p[0][0]), h = Math.abs(p[1][1] - p[0][1]); if (!layer) { x.fillStyle = alpha(c, .16); x.fillRect(a, b, w, h); continue; } const n = iOf(d.p[1].t) - iOf(d.p[0].t), m = Math.abs(n) * CH.step / 60, s1 = `${sg(dv, dig(d.p[0].v))} (${sg(dv / d.p[0].v * 100)}%)`, s2 = `${n} candle, ${m >= 1440 ? (m / 1440).toFixed(1) + " din" : m >= 60 ? (m / 60).toFixed(1) + " ghante" : m + " minute"}`; x.font = `600 15px ${F}`; x.textAlign = "center"; const tw = Math.max(x.measureText(s1).width, x.measureText(s2).width) + 18, ty = u ? b - 46 : b + h + 6; x.fillStyle = c; x.beginPath(); x.roundRect(a + w / 2 - tw / 2, ty, tw, 40, 4); x.fill(); x.fillStyle = "#fff"; x.fillText(s1, a + w / 2, ty + 12); x.fillText(s2, a + w / 2, ty + 29); }
      else if (layer) line();
      if (layer && on) for (const [a, b] of DR.hand(d)) { x.fillStyle = C.deep; x.strokeStyle = "#2f7bff"; x.lineWidth = 2; x.beginPath(); x.arc(a, b, 5, 0, 7); x.fill(); x.stroke(); }
    }
  },
  /* chuni hui drawing ki patti: rang, motai, delete, paper trade */
  bar() {
    const b = $("#dbar"), d = DR.sel; if (!d) { b.hidden = true; return; } b.hidden = false; const pos = d.type === "long" || d.type === "short";
    b.innerHTML = (pos ? `<button class="pt" data-a="paper">Paper trade lagao</button>` : COLS.map((c) => `<button class="sw ${c === d.c ? "on" : ""}" data-c="${c}" style="--c:${c}" aria-label="Rang"></button>`).join("") + [1, 2, 3].map((w) => `<button class="wd ${w === d.w ? "on" : ""}" data-w="${w}" aria-label="Motai ${w}"><i style="height:${w + .5}px"></i></button>`).join("")) + (d.type === "text" ? `<button data-a="edit">Badlo</button>` : "") + `<button data-a="copy">Copy</button><button data-a="del" class="dl">Mitao</button>`;
    $$("button", b).forEach((q) => (q.onclick = () => { const a = q.dataset; if (a.a === "del") return DR.del(d); if (a.a === "edit") { d.old = 1; return DR.ask(d); } if (a.a === "copy") { DR.snap(); const n = JSON.parse(JSON.stringify(d)); n.id = Math.random().toString(36).slice(2, 9); const o = (V.hi - V.lo) * .05; n.p.forEach((z) => (z.v -= o)); DR.items = DR.items.concat(n); DR.sel = n; DR.bar(); return DR.save(); } if (a.a === "paper") return DR.trade(d); DR.snap(); if (a.c) d.c = a.c; if (a.w) d.w = +a.w; DR.bar(); DR.save(); }));
  },
  async trade(d) { const [e, t, s] = d.p.map((q) => q.v), p = CH.k[CH.k.length - 1][4], near = Math.abs(p - e) < Math.abs(e - s) * .08, r = await act("paper/order", { pair, side: d.type === "long" ? "BUY" : "SELL", sl: s, tp: t, riskPct: +$("#trk").value || 1, ...(near ? {} : { entry: e }) }, near ? "Paper trade laga" : `Paper order laga. Price ${px(e)} par aate hi entry hogi`); if (r) pullChart(); },
};
$("#tools").innerHTML = TOOLS.map(([k, n, d]) => `<button data-t="${k}" title="${n}" aria-label="${n}" class="${k === "cur" ? "on" : ""}"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg></button>`).join("") +
  `<hr><button id="tmag" title="Magnet: nishaan candle ke high / low par chipke" class="${MAG ? "on" : ""}"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 4v6a5 5 0 0010 0V4h-3.4v6a1.6 1.6 0 01-3.2 0V4zM5 7h3.4M11.6 7H15"/></svg></button><button id="teye" title="Sab marking chhupao / dikhao"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5z"/><circle cx="10" cy="10" r="2.3"/></svg></button><button id="tundo" title="Wapas (Ctrl+Z)"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4L3.5 7.5 7 11M4 7.5h8a4 4 0 010 8H8"/></svg></button><button id="tdel" title="Is pair ki sab marking mitao"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M4 6h12M8 6V4h4v2M6 6l.7 10h6.6L14 6M8.7 9v4.5M11.3 9v4.5"/></svg></button>`;
$$("#tools [data-t]").forEach((b) => (b.onclick = () => DR.pick(b.dataset.t)));
$("#tmag").onclick = () => { MAG = !MAG; keep("mag", MAG); $("#tmag").classList.toggle("on", MAG); };
$("#teye").onclick = () => { DR.hide = !DR.hide; DR.sel = null; DR.bar(); $("#teye").classList.toggle("off", DR.hide); };
$("#tundo").onclick = () => DR.back();
$("#tdel").onclick = () => { if (!DR.items.length) return toast("Is pair par koi marking nahi hai"); const n = DR.items.length; DR.snap(); DR.items = []; DR.sel = null; DR.bar(); DR.save(); toast(`${n} marking mitayi. Wapas chahiye to Ctrl+Z`); };

/* ============ mouse: kheencho, zoom, axis ============ */
{
  const w = $("#cwrap"), at = (e) => { const r = $("#chart").getBoundingClientRect(); V.mx = e.clientX - r.left; V.my = e.clientY - r.top; };
  const zone = () => (!G ? "" : V.mx > G.W ? (V.my > G.H ? "" : "price") : V.my > G.H ? "time" : "plot"), tl = () => G && G.lines.find((l) => l.k && Math.abs(G.y(l.v) - V.my) < 8);
  const setR = (r) => { V.r = Math.max(-CH.k.length + 20, Math.min(60 + G.W / V.bw * .5, r)); V.follow = 0; };
  const zoom = (f, px0) => { const i = G.I(px0), nb = Math.max(1.2, Math.min(70, V.bw * f)), R = i + (G.W - px0) / nb; V.bw = nb; const atEnd = V.follow; setR(R - (CH.k.length - 1)); if (atEnd && px0 >= G.X(CH.k.length - 1) - 4) V.follow = 1; };
  w.onpointerdown = (e) => {
    if (e.target !== $("#chart") || !G || !CH?.k.length) return; if (e.button === 2) { DR.pick("cur"); DR.sel = null; DR.bar(); return; } if (e.button) return;
    document.activeElement?.blur?.(); at(e); $("#chart").setPointerCapture(e.pointerId); const z = zone();
    if (z === "price") { V.act = { m: "price", y: V.my, lo: V.lo, hi: V.hi }; V.auto = 0; return; } if (z === "time") { V.act = { m: "time", x: V.mx, bw: V.bw }; return; } if (z !== "plot") return;
    if (DR.tool !== "cur") { DR.down(); V.act = { m: "tool" }; return; }
    const l = tl(); if (l) { V.act = { m: "line", k: l.k }; return; }
    const q = DR.hit(); DR.rule = null; if (q) { if (DR.sel !== q.d) { DR.sel = q.d; DR.bar(); } V.act = { m: "draw", d: q.d, h: q.h, o: JSON.parse(JSON.stringify(q.d.p)), i: Math.round(G.I(V.mx)), v: G.inv(V.my), was: JSON.stringify(DR.items) }; return; }
    if (DR.sel) { DR.sel = null; DR.bar(); } V.act = { m: "pan", x: V.mx, y: V.my, r: V.r, lo: V.lo, hi: V.hi };
  };
  w.onpointermove = (e) => {
    at(e); if (!G) return; const a = V.act;
    if (a) {
      if (a.m === "price") { const s = G.H * .2, k = Math.max(.08, Math.min(12, (G.H - a.y + s) / Math.max(4, G.H - V.my + s))), c = (a.lo + a.hi) / 2, h = (a.hi - a.lo) / 2 * k; V.lo = c - h; V.hi = c + h; }
      else if (a.m === "time") { const nb = Math.max(1.2, Math.min(70, a.bw * Math.max(8, G.W - a.x) / Math.max(8, G.W - V.mx))); V.bw = nb; }
      else if (a.m === "line") { $(a.k === "sl" ? "#tsl" : "#ttp").value = plain(G.inv(V.my)); TK.touched = 1; info(); }
      else if (a.m === "draw") { a.mv = 1; DR.drag(a); }
      else if (a.m === "pan") { if (Math.abs(V.mx - a.x) > 2 || !V.follow) setR(a.r - (V.mx - a.x) / V.bw); if (!V.auto) { const d = (V.my - a.y) / G.H * (a.hi - a.lo); V.lo = a.lo + d; V.hi = a.hi + d; } }
    }
    if (DR.tmp) DR.move();
    const z = zone(); $("#chart").style.cursor = a?.m === "pan" ? "grabbing" : z === "price" ? "ns-resize" : z === "time" ? "ew-resize" : DR.tool !== "cur" ? "crosshair" : tl() ? "ns-resize" : DR.hit() ? "pointer" : "crosshair";
  };
  w.onpointerup = w.onpointercancel = (e) => { const a = V.act; V.act = null; if (a?.m === "tool") DR.up(); if (a?.m === "draw" && a.mv) { DR.undo.push(a.was); DR.save(); } if (a?.m === "pan" && V.r > 2 && Math.abs(V.r - ((CH.fc?.candles.length || 0) + 3)) < 3) V.follow = 1; if (e.pointerType === "touch") V.mx = null; };
  w.onpointerleave = () => { if (!V.act) V.mx = null; }; w.oncontextmenu = (e) => e.preventDefault();
  w.addEventListener("wheel", (e) => { if (!G || !CH?.k.length) return; e.preventDefault(); at(e); const d = Math.max(-120, Math.min(120, e.deltaMode ? e.deltaY * 30 : e.deltaY)); if (zone() === "price") { V.auto = 0; const k = Math.exp(d / 700), c = (V.lo + V.hi) / 2, h = (V.hi - V.lo) / 2 * k; V.lo = c - h; V.hi = c + h; } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) setR(V.r + (e.deltaX || d) / V.bw); else zoom(Math.exp(-d / 600), Math.min(V.mx, G.W)); }, { passive: false });
  w.ondblclick = (e) => { if (e.target !== $("#chart")) return; at(e); const z = zone(); if (z === "price") V.auto = 1; else if (z === "time") { V.bw = 8; V.follow = 1; } else if (DR.sel?.type === "text") { DR.sel.old = 1; DR.ask(DR.sel); } };
  $("#cauto").onclick = () => { V.auto = V.auto ? 0 : 1; }; $("#cnow").onclick = () => { V.follow = 1; V.auto = 1; }; $("#czi").onclick = () => zoom(1.25, G.X(CH.k.length - 1)); $("#czo").onclick = () => zoom(.8, G.X(CH.k.length - 1)); $("#crs").onclick = resetView;
  $("#cbig").onclick = () => { const b = $("#v-cockpit").classList.toggle("big"); $("#cbig").textContent = b ? "Chhota karo" : "Bada karo"; };
  $("#indb").onclick = () => { IND = !IND; keep("ind", IND); btns(); }; $("#fcb").onclick = () => { FCS = !FCS; keep("fc", FCS); btns(); chead(); };
}
function btns() { $("#indb").classList.toggle("on", !!IND); $("#fcb").classList.toggle("on", !!FCS); } btns();
document.addEventListener("keydown", (e) => {
  if (view !== "cockpit" || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; const k = e.key.toLowerCase();
  if (e.key === "Escape") { DR.pick("cur"); DR.sel = DR.rule = null; DR.bar(); } else if ((e.key === "Delete" || e.key === "Backspace") && DR.sel) { e.preventDefault(); DR.del(DR.sel); } else if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); DR.back(); } else if (e.altKey && { t: 1, h: 1, v: 1, f: 1 }[k]) { e.preventDefault(); DR.pick({ t: "trend", h: "hline", v: "vline", f: "fib" }[k]); }
});
