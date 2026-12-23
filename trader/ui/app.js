"use strict";
const TOK = document.querySelector("meta[name=st-token]").content;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const css = getComputedStyle(document.documentElement), C = {};
for (const k of ["deep", "sea", "shelf", "reef", "foam", "mist", "up", "down", "ghost", "upt", "downt"]) C[k] = css.getPropertyValue("--" + k).trim();
const F = "SofiaX, Sofia, sans-serif", calm = () => matchMedia("(prefers-reduced-motion:reduce)").matches || (S && !S.cfg.motion);
let S = null, CH = null, view = "cockpit", mode = "paper", pair = null, tf = "5", side = "BUY", down = 0;

async function api(p, body) {
  const r = await fetch("/api/" + p, { method: body ? "POST" : "GET", headers: { "X-ST-Token": TOK, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (r.status === 403) { location.reload(); throw Error("Dobara jud raha hoon"); }
  if (!r.ok || j.error) throw Error(j.error || "Kaam nahi hua");
  return body ? j.r : j;
}
let tt; function toast(m, bad) { const t = $("#toast"); t.textContent = m; t.className = "on" + (bad ? " bad" : ""); clearTimeout(tt); tt = setTimeout(() => (t.className = ""), bad ? 6500 : 3200); }
const act = async (p, b, ok) => { try { const r = await api(p, b); if (ok) toast(ok); await pull(); return r ?? {}; } catch (e) { toast(e.message, 1); return null; } };
const dig = (p) => (p >= 1000 ? 1 : p >= 20 ? 2 : p >= 1 ? 4 : 5);
const px = (p) => (p == null ? "–" : Number(p).toLocaleString("en-IN", { minimumFractionDigits: dig(p), maximumFractionDigits: dig(p) }));
const plain = (p) => Number(p).toFixed(dig(p));
const sg = (v, d = 2) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d), cl = (v) => (v > 0 ? "up" : v < 0 ? "dn" : "mu");
const usd = (v) => (v < 0 ? "−" : "") + "$" + Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cur = (v, a) => (a === "INR" ? "₹" : "$") + Number(v).toLocaleString("en-IN", { maximumFractionDigits: a === "INR" ? 0 : 2 });
const hm = (t) => new Date(t * 1000).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false }), dhm = (t) => new Date(t * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) + " " + hm(t);
/* paisa ginti karke badle */
const rolls = {};
function roll(el, v, f) {
  const k = el.id, a = rolls[k]; if (a && a.v === v) return;
  const from = a ? a.v : v, t0 = performance.now(); rolls[k] = { v };
  if (a && !calm()) { el.classList.remove("fl-up", "fl-dn"); void el.offsetWidth; el.classList.add(v > from ? "fl-up" : "fl-dn"); }
  const go = (t) => { if (rolls[k].v !== v) return; const p = calm() ? 1 : Math.min(1, (t - t0) / 700), e = 1 - (1 - p) ** 3; el.textContent = f(from + (v - from) * e); if (p < 1) requestAnimationFrame(go); }; go(t0);
}
let ac; function ping(kind) {
  if (!S || !S.cfg.sound) return;
  try { ac = ac || new AudioContext(); const seq = { ask: [660, 880, 1175], win: [523, 784], loss: [311, 233], sig: [740] }[kind];
    seq.forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * .13; o.frequency.value = f; o.type = "sine"; g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.12, t + .015); g.gain.exponentialRampToValueAtTime(.0001, t + .5); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + .55); }); } catch (e) { /* awaaz zaroori nahi */ }
}
/* canvas */
function fit(c) { const r = c.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2), w = Math.round(r.width * d), h = Math.round(r.height * d); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const x = c.getContext("2d"); x.setTransform(d, 0, 0, d, 0, 0); return [x, r.width, r.height]; }
const alpha = (h, a) => h + Math.round(a * 255).toString(16).padStart(2, "0");

/* ============ sonar: kaunsa pair kis taraf jhuka hai ============ */
const blips = {}; let sweep = 0;
function sonar(dt, T) {
  const [x, w, h] = fit($("#sonar")); x.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h - 26, R = Math.min(w / 2 - 14, h - 44), still = calm();
  x.lineWidth = 1; x.strokeStyle = C.reef;
  for (let i = 1; i <= 4; i++) { x.beginPath(); x.arc(cx, cy, R * i / 4, Math.PI, 0); x.stroke(); }
  x.beginPath(); x.moveTo(cx - R, cy); x.lineTo(cx + R, cy); x.stroke();
  x.font = "600 14px Sofia"; x.textAlign = "left"; x.fillStyle = C.downt; x.fillText("SELL", cx - R, cy + 18); x.textAlign = "right"; x.fillStyle = C.upt; x.fillText("BUY", cx + R, cy + 18); x.textAlign = "center"; x.fillStyle = C.mist; x.font = "14px Sofia"; x.fillText("ruko", cx, cy - R - 6);
  sweep = still ? Math.PI * .5 : (Math.sin(T / 2600) * .5 + .5) * Math.PI;
  const dir = Math.cos(T / 2600) > 0 ? 1 : -1;
  if (!still) for (let i = 0; i < 16; i++) { const a = Math.PI + sweep - dir * i * .022; if (a < Math.PI || a > 2 * Math.PI) continue; x.strokeStyle = alpha(C.upt, .3 * (1 - i / 16)); x.lineWidth = 2; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); x.stroke(); }
  if (!S) return;
  const rows = S.pairs.filter((p) => p.bias), used = [];
  rows.forEach((p) => {
    const b = p.bias, ds = [b.d.dir, b.h4.dir, b.h1.dir, b.m15.dir], s = Math.sign(b.score), agree = s ? ds.filter((d) => Math.sign(d) === s).length : 1;
    let ang = Math.PI * (.5 + b.score / 3.5 * .46), rad = R * (.36 + .6 * (Math.max(1, agree) - 1) / 3) - 2;
    for (let k = 0; k < 14 && used.some(([q, r]) => Math.hypot(Math.cos(q) * r - Math.cos(ang) * rad, Math.sin(q) * r - Math.sin(ang) * rad) < 31); k++) ang += (k % 2 ? -1 : 1) * (k + 1) * .11;
    ang = Math.max(.04, Math.min(Math.PI - .04, ang)); used.push([ang, rad]);
    const m = blips[p.p] = blips[p.p] || { a: Math.PI / 2, r: 4, g: 0 };
    m.a += (ang - m.a) * (still ? 1 : Math.min(1, dt / 420)); m.r += (rad - m.r) * (still ? 1 : Math.min(1, dt / 420));
    if (!still && Math.abs(sweep - m.a) < .05) m.g = 1; m.g = Math.max(0, m.g - dt / 1300);
    const X = cx - Math.cos(m.a) * -1 * m.r, Y = cy - Math.sin(m.a) * m.r, on = p.p === pair, col = /^BUY/.test(b.final) ? C.up : /^SELL/.test(b.final) ? C.down : C.mist;
    const XX = cx - Math.cos(m.a) * m.r; p._x = XX; p._y = Y;
    if (m.g > 0) { x.strokeStyle = alpha(col, m.g * .8); x.lineWidth = 1.5; x.beginPath(); x.arc(XX, Y, 5 + (1 - m.g) * 15, 0, 7); x.stroke(); }
    x.fillStyle = col; x.beginPath(); x.arc(XX, Y, on ? 6.5 : 5, 0, 7); x.fill(); if (on) { x.strokeStyle = C.ghost; x.lineWidth = 2; x.stroke(); }
    x.font = `${on ? 600 : 400} 13px ${F}`; x.fillStyle = on ? C.foam : alpha(C.foam, .5 + m.g * .5); x.textAlign = "center"; x.fillText(p.p.replace(/USDT?(\.P)?$/, ""), XX, Y - 9);
  });
}
$("#sonar").onclick = (e) => { const r = e.target.getBoundingClientRect(); let best, bd = 26; for (const p of S?.pairs || []) if (p._x != null) { const d = Math.hypot(p._x - e.clientX + r.left, p._y - e.clientY + r.top); if (d < bd) { bd = d; best = p.p; } } if (best) pick(best); };

/* ============ chart + future candles ============ */
const V = { n: 90, off: 0, lo: null, hi: null, last: null, gT: 0, gKey: "", mx: null, my: null, drag: null, dirty: true };
let G = null, IND = 1; try { IND = localStorage.st_ind !== "0"; } catch (e) { /* - */ }
function chart(dt, T) {
  const c = $("#chart"); if (!CH || !CH.k.length) return;
  const ghostAge = (T - V.gT) / 1000, K = CH.k, f = CH.fc, fl = f && f.candles.length;
  const [x, w, h] = fit(c), PR = 66, PB = 24, W = w - PR, H = h - PB, slots = V.n + (fl || 0) + 2, bw = W / slots;
  const end = K.length - V.off, start = Math.max(0, end - V.n), vis = K.slice(start, end), last = K[K.length - 1];
  V.last = V.last == null || Math.abs(V.last / last[4] - 1) > .02 || calm() ? last[4] : V.last + (last[4] - V.last) * Math.min(1, dt / 160);
  let lo = Math.min(...vis.map((b) => b[3])), hi = Math.max(...vis.map((b) => b[2]));
  const span0 = hi - lo;
  if (f && !V.off) for (const g of f.candles) { lo = Math.min(lo, Math.max(g.lo, lo - span0 * .35)); hi = Math.max(hi, Math.min(g.hi, hi + span0 * .35)); }
  const lines = tline(); for (const l of lines) if (l.v > lo - span0 * .8 && l.v < hi + span0 * .8) { lo = Math.min(lo, l.v); hi = Math.max(hi, l.v); }
  const pad = (hi - lo) * .07 || 1; lo -= pad; hi += pad;
  const e = calm() || V.lo == null || Math.abs((V.lo - lo) / (hi - lo)) > 3 ? 1 : Math.min(1, dt / 130); V.lo = V.lo == null ? lo : V.lo + (lo - V.lo) * e; V.hi = V.hi == null ? hi : V.hi + (hi - V.hi) * e;
  const y = (p) => H - (p - V.lo) / (V.hi - V.lo) * H, X = (i) => (i - start + .5) * bw, inv = (yy) => V.lo + (H - yy) / H * (V.hi - V.lo);
  G = { X, y, inv, start, end, bw, W, H, lines };
  x.clearRect(0, 0, w, h);
  /* grid */
  const raw = (V.hi - V.lo) / 6, mg = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((q) => q * mg).find((q) => q >= raw);
  x.font = `15px ${F}`; x.textBaseline = "middle"; x.textAlign = "left";
  for (let p = Math.ceil(V.lo / step) * step; p < V.hi; p += step) { const yy = y(p); x.fillStyle = C.sea; x.fillRect(0, yy, W, 1); x.fillStyle = C.mist; x.fillText(px(p), W + 8, yy); }
  x.textAlign = "center"; const every = Math.ceil(76 / bw);
  for (let i = start; i < end; i++) if (i % every === 0) { x.fillStyle = C.mist; x.fillText(CH.step >= 86400 ? dhm(K[i][0]).slice(0, 6) : hm(K[i][0]), X(i), H + 13); }
  x.save(); x.beginPath(); x.rect(0, 0, W, H); x.clip();
  /* kal ka high / low */
  x.textAlign = "left"; x.font = "13.5px Sofia";
  for (const [v, n] of [[CH.pdh, "Kal ka high"], [CH.pdl, "Kal ka low"]]) if (v && v > V.lo && v < V.hi) { x.strokeStyle = alpha(C.mist, .55); x.lineWidth = 1; x.setLineDash([2, 5]); x.beginPath(); x.moveTo(0, y(v)); x.lineTo(W, y(v)); x.stroke(); x.setLineDash([]); x.fillStyle = C.mist; const yy = y(v), tx = W * .3; x.fillText(n, tx, yy < 20 ? yy + 12 : yy - 9); }
  /* candles: hari khokhli, laal bhari */
  const cw = Math.max(1.5, bw * .66);
  const candle = (cx, o, hh, ll, cc, g) => { const u = cc >= o, col = g ? C.ghost : u ? C.up : C.down, t = y(Math.max(o, cc)), b = Math.max(y(Math.min(o, cc)), t + 1.4); x.strokeStyle = col; x.fillStyle = col; x.lineWidth = 1.3; x.beginPath(); x.moveTo(cx, y(hh)); x.lineTo(cx, t); x.moveTo(cx, b); x.lineTo(cx, y(ll)); x.stroke(); if (u && cw > 3.5) { x.fillStyle = C.deep; x.fillRect(cx - cw / 2, t, cw, b - t); x.strokeRect(cx - cw / 2, t, cw, b - t); } else x.fillRect(cx - cw / 2, t, cw, b - t); };
  for (let i = start; i < end; i++) { const b = K[i], live = i === K.length - 1, cc = live ? V.last : b[4]; candle(X(i), b[1], Math.max(b[2], cc), Math.min(b[3], cc), cc); }
  /* 9/21 EMA indicator */
  const I = CH.ind; let bx = [];
  if (I && IND) {
    const ix = (t) => Math.round((t - K[0][0]) / CH.step) < K.length && K[Math.round((t - K[0][0]) / CH.step)]?.[0] === t ? Math.round((t - K[0][0]) / CH.step) : K.findIndex((b) => b[0] === t);
    for (const [a, z, v, d] of I.line) { const p = ix(a), q = ix(z); if (q < start || p > end) continue; x.strokeStyle = alpha(d > 0 ? C.upt : C.downt, .8); x.lineWidth = 1.4; x.beginPath(); x.moveTo(X(p < 0 ? start : p), y(v)); x.lineTo(X(q), y(v)); x.stroke(); }
    for (const [arr, col] of [[I.s, "#e8833a"], [I.f, "#5aa2f0"]]) { x.strokeStyle = col; x.lineWidth = 1.7; x.lineJoin = "round"; x.beginPath(); for (let i = start; i < end; i++) i === start ? x.moveTo(X(i), y(arr[i])) : x.lineTo(X(i), y(arr[i])); x.stroke(); }
    const s4 = Math.max(3, Math.min(5, bw * .5));
    for (const [t, d] of I.x) { const i = ix(t); if (i < start || i >= end) continue; const yy = d > 0 ? y(K[i][3]) + 12 : y(K[i][2]) - 12; x.strokeStyle = d > 0 ? C.upt : C.downt; x.lineWidth = 1.8; x.beginPath(); x.moveTo(X(i) - s4, yy - s4); x.lineTo(X(i) + s4, yy + s4); x.moveTo(X(i) + s4, yy - s4); x.lineTo(X(i) - s4, yy + s4); x.stroke(); }
    for (const [t, d] of I.tri) { const i = ix(t); if (i < start || i >= end) continue; const yy = d > 0 ? y(K[i][3]) + 12 : y(K[i][2]) - 12; x.fillStyle = alpha(d > 0 ? C.upt : C.downt, .75); x.beginPath(); x.moveTo(X(i), yy - d * s4); x.lineTo(X(i) - s4, yy + d * s4); x.lineTo(X(i) + s4, yy + d * s4); x.fill(); }
    bx = I.box.map(([t, d]) => [ix(t), d]).filter(([i]) => i >= start && i < end);
  }
  /* future candles */
  if (f && !V.off) {
    const base = K.findIndex((b) => b[0] === f.t), s0 = base < 0 ? K.length - 1 : base, dl = s0 === K.length - 2 ? V.last - f.candles[0].c : 0, /* chalti candle se jodo */ A = (i) => (calm() ? 1 : Math.max(0, Math.min(1, (ghostAge - i * .13) / .4)));
    x.beginPath(); x.moveTo(X(Math.max(s0, K.length - 1)), y(V.last)); f.candles.forEach((g, i) => { const a = A(i); if (s0 + 1 + i >= K.length) x.lineTo(X(s0 + 1 + i), y(V.last + (g.hi + dl - V.last) * a)); }); [...f.candles].reverse().forEach((g, j) => { const i = fl - 1 - j, a = A(i); if (s0 + 1 + i >= K.length) x.lineTo(X(s0 + 1 + i), y(V.last + (g.lo + dl - V.last) * a)); }); x.closePath(); x.fillStyle = alpha(C.ghost, .1); x.fill();
    const breathe = calm() ? .8 : .68 + .22 * Math.sin(T / 700);
    f.candles.forEach((g, i) => { const n = s0 + 1 + i, a = A(i); if (a <= 0 || n < K.length - 0) return; const m = (v) => g.o + (v - g.o) * a; x.globalAlpha = breathe * a; x.setLineDash([3, 2.5]); candle(X(n), g.o + dl, m(g.h) + dl, m(g.l) + dl, m(g.c) + dl, 1); x.setLineDash([]); x.globalAlpha = 1; });
    x.fillStyle = C.ghost; x.font = "14px Sofia"; x.textAlign = "right"; x.fillText("andaza", W - 6, Math.max(14, y(f.candles[fl - 1].hi + dl) - 10));
  }
  for (const [i, d] of bx) { x.font = "600 12.5px Sofia"; const n = d > 0 ? "BUY" : "SELL", w2 = x.measureText(n).width + 12, yy = d > 0 ? Math.min(y(K[i][3]) + 20, H - 20) : Math.max(y(K[i][2]) - 38, 2); x.fillStyle = d > 0 ? C.up : C.down; x.beginPath(); x.roundRect(X(i) - w2 / 2, yy, w2, 18, 3); x.fill(); x.fillStyle = d > 0 ? "#02201a" : "#2b0500"; x.textAlign = "center"; x.fillText(n, X(i), yy + 9.5); }
  /* trades */
  x.textAlign = "center";
  for (const t of CH.trades) { let i = K.findIndex((b) => b[0] <= t.t && t.t < b[0] + CH.step); if (i < start || i >= end || (!t.taken && t.kind === "tri")) continue; const buy = t.side === "BUY", yy = buy ? y(K[i][3]) + 13 : y(K[i][2]) - 13; x.fillStyle = t.taken ? (buy ? C.upt : C.downt) : alpha(C.mist, .7); x.beginPath(); x.arc(X(i), yy, 4.5, 0, 7); x.fill(); x.strokeStyle = C.foam; x.lineWidth = 1.2; if (t.taken) x.stroke(); if (t.status === "CLOSED" && t.taken && bw > 5) { x.font = `15px ${F}`; x.fillText(sg(t.R, 1), X(i), yy + (buy ? 15 : -15)); } }
  x.restore();
  /* SL / target / entry line (ticket wali kheenchi ja sakti hai) */
  x.font = `600 15px ${F}`;
  for (const l of lines) { const yy = y(l.v); if (yy < 0 || yy > H) continue; x.strokeStyle = l.c; x.lineWidth = V.drag && V.drag.k === l.k ? 2.5 : 1.3; x.setLineDash(l.k ? [7, 4] : []); x.beginPath(); x.moveTo(0, yy); x.lineTo(W, yy); x.stroke(); x.setLineDash([]); x.fillStyle = l.c; x.textAlign = "left"; const tw = x.measureText(l.n).width + 14; x.fillRect(l.k ? 90 : 8, yy - 10, tw, 20); x.fillStyle = C.deep; x.fillText(l.n, l.k ? 97 : 15, yy + .5); }
  /* abhi ka price */
  const ly = y(V.last), up = last[4] >= last[1]; x.fillStyle = up ? C.up : C.down; x.fillRect(W, ly - 11, PR, 22); x.fillStyle = up ? "#02201a" : "#2b0500"; x.textAlign = "left"; x.fillText(px(V.last), W + 8, ly + .5);
  if (!V.off && !calm()) { const pu = T % 1800 / 1800; x.strokeStyle = alpha(up ? C.up : C.down, 1 - pu); x.lineWidth = 1.5; x.beginPath(); x.arc(X(K.length - 1), ly, 3 + pu * 13, 0, 7); x.stroke(); }
  /* crosshair */
  const tip = $("#ctip"); if (V.mx != null && V.mx < W && V.my < H && !V.drag && !V.pan) { const i = Math.floor(V.mx / bw) + start, b = K[i], g = !b && f && f.candles[i - K.length + (K[K.length - 1][0] > f.t ? 1 : 0)]; x.strokeStyle = alpha(C.mist, .5); x.lineWidth = 1; x.beginPath(); x.moveTo(0, V.my); x.lineTo(W, V.my); x.moveTo(X(i), 0); x.lineTo(X(i), H); x.stroke(); x.fillStyle = C.reef; x.fillRect(W, V.my - 11, PR, 22); x.fillStyle = C.foam; x.fillText(px(inv(V.my)), W + 8, V.my + .5);
    if (b || g) { const o = b || [g.t, g.o, g.h, g.l, g.c]; tip.hidden = false; tip.innerHTML = `${g ? '<b class="gh">Andaza</b> ' : ""}${dhm(o[0])}<br><span class="num">O ${px(o[1])} &nbsp;H ${px(o[2])}<br>L ${px(o[3])} &nbsp;C ${px(o[4])}</span>`; tip.style.left = (V.mx > W / 2 ? V.mx - tip.offsetWidth - 14 : V.mx + 14) + "px"; tip.style.top = Math.min(V.my + 14, H - 70) + "px"; } else tip.hidden = true; } else tip.hidden = true;
}
function tline() {
  const o = []; if (!S) return o;
  for (const t of S.open.filter((t) => t.pair === pair).slice(0, 3)) o.push({ v: t.entry, n: `${t.side} entry`, c: C.foam }, { v: t.sl, n: t.be ? "SL (entry par)" : "SL", c: C.down }, { v: t.tp, n: "Target", c: C.up });
  if (TK.on) { const a = +$("#tsl").value, b = +$("#ttp").value; if (a) o.push({ k: "sl", v: a, n: "SL kheencho", c: C.down }); if (b) o.push({ k: "tp", v: b, n: "Target kheencho", c: C.up }); }
  return o;
}
{ const w = $("#cwrap"), at = (e) => { const r = w.getBoundingClientRect(); V.mx = e.clientX - r.left; V.my = e.clientY - r.top; };
  const near = () => G && G.lines.find((l) => l.k && Math.abs(G.y(l.v) - V.my) < 9);
  w.onpointermove = (e) => { at(e); if (V.drag) { $(V.drag.k === "sl" ? "#tsl" : "#ttp").value = plain(G.inv(V.my)); info(); } else if (V.pan) V.off = Math.max(0, Math.min(CH.k.length - 30, Math.round(V.pan.o + (V.mx - V.pan.x) / G.bw))); w.style.cursor = V.drag || near() ? "ns-resize" : V.pan ? "grabbing" : "crosshair"; };
  w.onpointerdown = (e) => { at(e); if (!CH || !G) return; w.setPointerCapture(e.pointerId); const l = near(); if (l) V.drag = l; else V.pan = { x: V.mx, o: V.off }; };
  w.onpointerup = w.onpointercancel = () => { V.drag = V.pan = null; }; w.onpointerleave = () => { V.mx = null; };
  w.addEventListener("wheel", (e) => { e.preventDefault(); V.n = Math.max(25, Math.min(230, Math.round(V.n * (e.deltaY > 0 ? 1.12 : .89)))); }, { passive: false }); w.ondblclick = () => { V.off = 0; V.n = 90; }; }

/* ============ chhoti animation ============ */
let think = 0;
function wave(T) { const [x, w, h] = fit($("#wave")); x.clearRect(0, 0, w, h); const a = calm() ? 0 : Math.max(.12, think); think = Math.max(0, think - .006); x.strokeStyle = C.ghost; x.lineWidth = 1.8; x.beginPath(); for (let i = 0; i <= w; i += 2) { const q = Math.sin(i / w * Math.PI), v = (Math.sin(i / 7 + T / 190) * .6 + Math.sin(i / 3.6 - T / 120) * .4) * q * a * h * .46; i ? x.lineTo(i, h / 2 + v) : x.moveTo(i, h / 2 + v); } x.stroke(); }
function logo(x, r, p) { x.lineCap = "round"; x.lineWidth = r * .16; for (let i = 1; i <= 2; i++) { x.strokeStyle = alpha(C.ghost, i === 1 ? 1 : .55); x.beginPath(); x.arc(0, r * .55, r * .5 * i + p * 2, Math.PI * 1.22, Math.PI * 1.78); x.stroke(); } x.fillStyle = C.upt; x.fillRect(-r * .13, r * .18, r * .26, r * .5); x.fillRect(-r * .03, r * .02, r * .06, r * .85); }
{ const c = $("#logo"), x = c.getContext("2d"); x.translate(28, 24); logo(x, 26, 0); }
const t00 = performance.now();
function boot(T) { const b = $("#boot"); if (!b) return; const t = (T - t00) / 1000, [x, w, h] = fit($("#bootc")); x.clearRect(0, 0, w, h); for (let i = 0; i < 4; i++) { const q = t * 1.15 - i * .22; if (q <= 0 || q > 1.3) continue; x.strokeStyle = alpha(C.upt, Math.max(0, .75 * (1 - q / 1.3))); x.lineWidth = 2.5; x.beginPath(); x.arc(w / 2, h / 2, q * Math.max(w, h) * .5, 0, 7); x.stroke(); } if ((t > 1.35 || calm()) && S) { b.classList.add("off"); setTimeout(() => b.remove(), 480); } else if (t > 5) $("#boott").textContent = "Agent se jud raha hoon..."; }
let pT = 0; function frame(T) { requestAnimationFrame(frame); if (document.hidden) return; const dt = Math.min(100, T - pT); if (dt < 30) return; pT = T; boot(T); if (view === "cockpit") { sonar(dt, T); chart(dt, T); wave(T); } if (view === "cockpit") rings(); }

/* ============ data ============ */
let busy; async function pull() { if (busy) return busy; return (busy = (async () => { try { const s = await api("state"); const first = !S; down = 0; const old = S; S = s; draw(old, first); } catch (e) { if (++down > 2) { banner("Agent se jawab nahi aa raha. Kuch second me khud wapas aa jayega.", 1); } } finally { busy = null; } })()); }
let cseq = 0; async function pullChart() { if (!pair || view !== "cockpit") return; const q = ++cseq; try { const c = await api(`chart?pair=${encodeURIComponent(pair)}&tf=${tf}`); if (q !== cseq) return; const k = c.fc ? `${pair}|${tf}|${c.fc.t}` : ""; if (k !== V.gKey) { V.gKey = k; V.gT = performance.now(); } if (!CH || CH.pair !== c.pair || CH.tf !== c.tf) { V.lo = V.hi = V.last = null; V.off = 0; } CH = c; chead(); if (!TK.touched) auto(); info(); } catch (e) { /* agli baar */ } }
function pick(p) { if (p === pair) return; pair = p; TK.touched = 0; try { localStorage.st_pair = p; } catch (e) { /* - */ } pairsUI(); pullChart(); }
function banner(h, bad) { const b = $("#banner"); if (!h) { b.hidden = true; return; } b.hidden = false; b.innerHTML = h; b.style.background = bad ? C.down : ""; }

function draw(old, first) {
  roll($("#bal"), S.acct.bal, usd); const td = $("#tod"); roll(td, S.today.usd, (v) => (v > 0 ? "+" : "") + usd(v)); td.className = "num " + cl(S.today.usd);
  const L = S.live; mode = L.on ? "live" : "paper"; $("#mode").classList.toggle("live", L.on); $$("#mode button").forEach((b) => b.classList.toggle("on", b.dataset.m === mode)); $("#stop").hidden = !(L.on || L.positions.length);
  $("#lbal").hidden = !L.wallet; if (L.wallet) roll($("#lbalv"), L.wallet.wallet + L.wallet.upnl, (v) => cur(v, L.wallet.asset));
  const c = S.conn, dot = (n, k, t) => `<span title="${esc(t)}"><i class="${k}"></i>${n}</span>`, bars = c.bars != null && c.bars < 240;
  $("#eyes").innerHTML = dot("Signal", c.own != null && c.own < 420 ? "ok" : S.cfg.own ? "wait" : "", c.own != null && c.own < 420 ? "App khud har candle par 9/21 EMA ke signal dekh raha hai" : S.cfg.own ? "Agli candle band hote hi jaanch hogi" : "App ka apna signal band hai (Settings)") + dot("TradingView", bars ? "ok" : c.ext != null && c.ext < 180 ? "wait" : "", bars ? "Chrome ki aankh signal padh rahi hai" : c.ext != null && c.ext < 180 ? "Chrome juda hai par agent Pause hai ya chart load ho raha hai" : "Chrome band hai ya extension nahi juda") + dot("Price", c.shark != null && c.shark < 90 ? "ok" : c.binance != null && c.binance < 90 ? "wait" : "", c.shark != null && c.shark < 90 ? "Shark ka live price" : c.binance != null && c.binance < 90 ? "Shark ka price nahi mila, Binance se aa raha" : "Live price nahi mil raha");
  const n = S.sugg.length; $("#nsugg").textContent = n || "";
  if (first && L.on) $("#trk").value = L.riskPct;
  if (down === 0) S.update ? banner('Naya update taiyaar hai. Asli trade mode chalu hai isliye khud nahi lagaya. <button id="upb">Abhi lagao</button>') : banner(S.old && !seen("v2") ? `Purana paper balance ${usd(S.old.bal)} sahi nahi tha: usme fees nahi kat-ti thi aur entry asli se behtar maani jati thi. Isliye naya sahi hisaab ${usd(S.acct.start)} se shuru kiya. <button id="v2b">Samajh gaya</button>` : "");
  if ($("#v2b")) $("#v2b").onclick = () => { try { localStorage.st_v2 = 1; } catch (e) { S.old = null; } draw(S); }; if ($("#upb")) $("#upb").onclick = () => act("update", {}, "Update lag raha hai, app 1 minute me wapas aayega");
  if (!pair) { let p; try { p = localStorage.st_pair; } catch (e) { /* - */ } pair = S.pairs.some((q) => q.p === p) ? p : S.pairs[0]?.p; pullChart(); }
  pairsUI(old); openUI(); permUI(old); sochUI(first); if (old) { const a = new Set(old.open.map((t) => t.id)); for (const t of old.open) if (t.status === "OPEN" && !S.open.some((q) => q.id === t.id)) ping(S.today.usd >= old.today.usd ? "win" : "loss"); }
  ({ trades: tradesUI, seekh: seekhUI, report: reportUI, set: setUI }[view] || (() => {}))(first);
}
const seen = (k) => { try { return localStorage["st_" + k]; } catch (e) { return 1; } };
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const word = (f) => (f ? f.replace(" - ruko", ", ruko").replace("MIXED", "Saaf nahi").replace("(halka)", "halka") : "bias ban raha hai"), bc = (f) => (/^BUY/.test(f) ? "up" : /^SELL/.test(f) ? "dn" : "mu"), ar = (d) => (d > 0 ? '<i class="up">▲</i>' : d < 0 ? '<i class="dn">▼</i>' : "<i>●</i>");
const lastPx = {};
function pairsUI() {
  const rank = (p) => (p.bias ? -Math.abs(p.bias.score) : 9);
  $("#pairs").innerHTML = S.pairs.slice().sort((a, b) => rank(a) - rank(b)).map((p) => { const b = p.bias, o = lastPx[p.p], fl = o && p.px && o !== p.px ? (p.px > o ? "fl-up" : "fl-dn") : ""; lastPx[p.p] = p.px;
    return `<button class="pr ${p.p === pair ? "on" : ""}" data-p="${esc(p.p)}" title="${b ? esc(b.d.txt + (b.note ? ". " + b.note : "")) : ""}"><b>${esc(p.p)}</b><span class="num ${fl}">${px(p.px)}</span><span class="f ${bc(b?.final)}">${word(b?.final)}</span><span class="tf">${b ? `<span>1D ${ar(b.d.dir)}</span><span>4H ${ar(b.h4.dir)}</span><span>1H ${ar(b.h1.dir)}</span><span>15 ${ar(b.m15.dir)}</span>` : ""}</span></button>`; }).join("");
  $$(".pr").forEach((b) => (b.onclick = () => pick(b.dataset.p)));
}
const TFN = [["5", "5m"], ["15", "15m"], ["60", "1H"], ["240", "4H"], ["D", "1D"]];
$("#tfs").innerHTML = TFN.map(([k, n]) => `<button data-t="${k}">${n}</button>`).join(""); $("#indb").onclick = () => { IND = !IND; try { localStorage.st_ind = IND ? "1" : "0"; } catch (e) { /* - */ } $("#indb").classList.toggle("on", !!IND); };
$$("#tfs button").forEach((b) => (b.onclick = () => { tf = b.dataset.t; TK.touched = 0; chead(); pullChart(); }));
function chead() {
  $("#cpair").textContent = pair || "–"; $$("#tfs button").forEach((b) => b.classList.toggle("on", b.dataset.t === tf));
  const e = $("#cempty"), k = CH?.k || []; e.hidden = !!k.length; if (!k.length) { e.innerHTML = `<p>${esc(pair)} ki candles abhi nahi mil rahi.<br>Internet dekho, ya Chrome me TradingView wala agent chalu karo.</p>`; $("#fcbox").innerHTML = ""; return; }
  $("#cprice").textContent = px(k[k.length - 1][4]); const f = CH.fc; $("#indb").classList.toggle("on", !!IND);
  if (!f) { $("#fcbox").innerHTML = "Future candles ke liye zyada history chahiye"; return; }
  const s = f.stat, hit = s.n ? Math.round(100 * s.w / s.n) : null;
  $("#fcbox").innerHTML = `<b>Agli ${f.H} candle: ${f.pUp >= 60 ? "upar ka jhukaav" : f.pUp <= 40 ? "neeche ka jhukaav" : "koi saaf taraf nahi"}</b> <span class="num">(${f.k} me se ${Math.round(f.k * f.pUp / 100)} baar upar)</span><br>` + (s.n >= 10 ? `Mera record: ${s.n} me ${hit}% sahi. ${hit > 55 && s.n >= 50 ? "" : "Sikka uchhalne par 50% hota hai."}` : `Record ban raha hai (${s.n}/10). Abhi is par trade mat lo.`);
}
function openUI() {
  const rows = S.live.positions.map((p) => ({ live: 1, p })).concat(S.open.map((t) => ({ t })));
  $("#open").innerHTML = rows.map(({ live, p, t }) => {
    if (live) return `<div class="op"><span class="live">Asli: ${esc(p.contractPair)}</span><span>${/LONG|BUY/i.test(p.positionType) ? "BUY" : "SELL"} ${p.quantity ?? p.positionAmount}, entry ${px(p.entryPrice)}, ${p.leverage}x${p.liquidationPrice ? `, liquidation ${px(p.liquidationPrice)}` : ""}</span><span></span><button class="x" data-l="${esc(p.positionId)}">Band karo</button></div>`;
    const a = Math.min(t.sl0, t.tp), z = Math.max(t.sl0, t.tp), P = (v) => Math.max(0, Math.min(100, 100 * (t.side === "BUY" ? v - t.sl0 : t.sl0 - v) / (z - a))), e = P(t.entry), n = t.u ? P(t.u.px) : e, good = t.u && t.u.R >= 0;
    return `<div class="op"><span><b class="${t.side === "BUY" ? "up" : "dn"}">${t.side}</b> ${esc(t.pair)}</span>` + (t.status === "PENDING" ? `<span class="mu">Entry ${px(t.entry)} ka intezar</span><span></span>` : `<span class="bar" title="SL ${px(t.sl)}, entry ${px(t.entry)}, target ${px(t.tp)}"><u style="left:${Math.min(e, n)}%;width:${Math.abs(n - e)}%;background:${good ? C.up : C.down}"></u><i style="left:${e}%"></i><em style="left:${n}%;background:${good ? C.up : C.down}"></em></span><span class="num ${good ? "up" : "dn"}">${t.u ? sg(t.u.R) + "R" : ""}</span>`) + `<button class="x" data-c="${t.id}">${t.status === "PENDING" ? "Radd" : "Band karo"}</button></div>`;
  }).join("");
  $$("#open [data-c]").forEach((b) => (b.onclick = () => act("paper/close", { id: b.dataset.c }, "Paper trade band kiya")));
  $$("#open [data-l]").forEach((b) => (b.onclick = () => ask(b, "Pakka band? Dobara dabao", () => act("live/close", { id: b.dataset.l }, "Asli trade band karne ka order gaya"))));
}
function ask(b, txt, fn) { if (b.dataset.sure) { fn(); return; } const o = b.textContent; b.dataset.sure = 1; b.textContent = txt; setTimeout(() => { delete b.dataset.sure; b.textContent = o; }, 3500); }
/* permission card */
let permKey = "";
function permUI(old) {
  const L = S.live, ps = L.props.filter((p) => ["WAIT", "ARMED", "SENDING"].includes(p.status) || (S.now - p.t < 1200 && ["PLACED", "UNKNOWN", "FAILED", "EXPIRED"].includes(p.status) && !gone.has(p.id))).slice(-3).reverse(), key = JSON.stringify([ps.map((p) => [p.id, p.status, p.msg]), L.lock]);
  if (old && ps.some((p) => p.status === "WAIT" && !old.live.props.some((q) => q.id === p.id))) ping("ask");
  if (key === permKey || $(".hold.h")) return; permKey = key;
  $("#perm").innerHTML = (L.lock ? `<div class="pc"><p class="bad msg">${esc(L.lock.why)}</p></div>` : "") + ps.map((p) => {
    const w = p.status === "WAIT", a = p.asset;
    return `<div class="pc" data-id="${p.id}"><h3><span>${w ? "Asli trade ki ijaazat?" : { ARMED: "Entry ka intezar", SENDING: "Order ja raha hai", PLACED: "Asli trade laga", UNKNOWN: "Order ka pata nahi", FAILED: "Order nahi laga", EXPIRED: "Card radd hua" }[p.status]}</span>${w || p.status === "ARMED" ? `<canvas class="cd" data-e="${p.exp}" data-t="${p.t}"></canvas>` : ""}</h3>
      <p><b class="${p.side === "BUY" ? "up" : "dn"}">${p.side}</b> ${esc(p.sym)} <span class="mu">${esc(p.why)}</span></p>
      ${w || p.status === "ARMED" ? `<dl><div><dt>SL lage to jayega</dt><dd class="dn big">${cur(p.loss, a)}</dd></div><div><dt>Target par aayega</dt><dd class="up big">${p.gain ? cur(p.gain, a) : "–"}</dd></div><div><dt>Fees</dt><dd>${cur(p.fees, a)}</dd></div><div><dt>Entry</dt><dd>${px(p.entry)}</dd></div><div><dt>SL</dt><dd>${px(p.sl)}</dd></div><div><dt>Target</dt><dd>${px(p.tp)}</dd></div><div><dt>Quantity</dt><dd>${p.qty}</dd></div><div><dt>Margin</dt><dd>${cur(p.margin, a)}</dd></div><div><dt>Leverage</dt><dd>${p.lev}x</dd></div></dl>` : ""}
      ${p.msg ? `<p class="msg ${p.slOk === false || p.status === "UNKNOWN" ? "bad" : ""}">${esc(p.msg)}</p>` : ""}
      ${w ? `<button class="go red hold"><span>Haan, daba kar rakho</span></button>` : ""}${w || p.status === "ARMED" ? `<button class="no" data-n>Nahi, radd karo</button>` : p.slOk === false || p.status === "UNKNOWN" ? "" : `<button class="no" data-h>Hatao</button>`}</div>`; }).join("");
  $$("#perm .pc[data-id]").forEach((d) => { const id = d.dataset.id, h = $(".hold", d); if (h) hold(h, () => act("live/approve", { id }, "Ijaazat mil gayi. Entry aate hi order jayega.")); const n = $("[data-n]", d); if (n) n.onclick = () => act("live/reject", { id }, "Radd kiya"); const x = $("[data-h]", d); if (x) x.onclick = () => { gone.add(id); permKey = ""; permUI(); }; });
}
const gone = new Set();
function hold(b, fn) { let t; const off = () => { clearTimeout(t); b.classList.remove("h"); }; const on = (e) => { if (e.type === "keydown" && (e.repeat || ![" ", "Enter"].includes(e.key))) return; e.preventDefault(); b.classList.add("h"); clearTimeout(t); t = setTimeout(() => { off(); b.disabled = true; fn(); }, 1200); }; b.onpointerdown = b.onkeydown = on; b.onpointerup = b.onpointerleave = b.onkeyup = b.onblur = off; }
function rings() { for (const c of $$(".cd")) { const [x, w] = fit(c), t0 = +c.dataset.t, e = +c.dataset.e, now = Date.now() / 1000, p = Math.max(0, Math.min(1, (e - now) / (e - t0))), s = Math.max(0, Math.round(e - now)); x.clearRect(0, 0, w, w); x.lineWidth = 3; x.strokeStyle = C.reef; x.beginPath(); x.arc(w / 2, w / 2, w / 2 - 3, 0, 7); x.stroke(); x.strokeStyle = C.ghost; x.beginPath(); x.arc(w / 2, w / 2, w / 2 - 3, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); x.stroke(); x.fillStyle = C.foam; x.font = `600 14px ${F}`; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(s > 99 ? Math.ceil(s / 60) + "m" : s, w / 2, w / 2 + .5); } }
/* soch */
let lastTh = 0; const ICO = { yes: ["M4 10l4 4 8-9", "upt"], no: ["M5 5l9 9M14 5l-9 9", "downt"], half: ["M4 9.5h11", "ghost"] };
function sochUI(first) {
  const th = S.thoughts, main = [...th].reverse().find((t) => t.steps) || null, newest = th[th.length - 1];
  if (!th.length) { if (!$("#now").innerHTML) $("#now").innerHTML = `<p class="mu">${S.pairs.length} pair par nazar hai. Agla signal aate hi yahan dikhega ki main kya kya jaanch raha hoon aur kyun lo ya mat lo.</p>`; return; }
  if (newest.i === lastTh) return; const fresh = !first && newest.i > lastTh; lastTh = newest.i; if (fresh) { think = 1; if (newest.steps) ping("sig"); }
  $("#past").innerHTML = th.filter((t) => t !== main).slice(-14).reverse().map((t) => `<button class="pt" data-p="${esc(t.pair || "")}"><time>${hm(t.t)}</time><div>${esc(t.title)}<br><span>${esc(t.text)}</span></div></button>`).join(""); $$("#past .pt").forEach((b) => (b.onclick = () => b.dataset.p && pick(b.dataset.p)));
  if (main && $("#now").dataset.i !== String(main.i)) { const N = $("#now"); N.dataset.i = main.i; N.innerHTML = `<div class="th"><h3>${esc(main.title)}<time>${hm(main.t)}</time></h3>${main.steps.map((s) => { const [d, c] = ICO[s.ok] || ICO.half; return `<div class="st"><svg viewBox="0 0 20 20" fill="none" stroke="${C[c]}" stroke-width="2.4" stroke-linecap="round"><path d="${d}"/></svg><span>${esc(s.k)}</span><b>${esc(s.v)}</b></div>`; }).join("")}<div class="vd ${main.ok}">${esc(main.text)}</div></div>`; const el = $$(".st,.vd", N), gap = first || calm() ? 60 : 480; el.forEach((e, i) => setTimeout(() => e.classList.add("in"), 80 + i * gap)); if (fresh && main === newest && main.pair) pick(main.pair); }
}
/* ticket */
const TK = { on: 0, touched: 0 };
function auto() { if (!CH?.k.length) return; const k = CH.k, p = k[k.length - 1][4], n = Math.min(14, k.length - 1); let a = 0; for (let i = k.length - n; i < k.length; i++) a += k[i][2] - k[i][3]; a = Math.max(a / n * 1.8, p * (S?.pairs.find((q) => q.p === pair)?.cost || .14) / 100 / .33); const s = side === "BUY" ? 1 : -1; $("#tsl").value = plain(p - s * a); $("#ttp").value = plain(p + s * a * (S?.cfg.rr || 2)); }
function info() {
  const live = mode === "live", b = $("#tgo"); b.textContent = live ? "Asli trade ka card banao" : "Paper trade lagao"; b.classList.toggle("red", live);
  const k = CH?.k, p = k?.length && k[k.length - 1][4], a = +$("#tsl").value, t = +$("#ttp").value, r = +$("#trk").value, bad = !p || !a || !t || (side === "BUY" ? a >= p || t <= p : a <= p || t >= p); b.disabled = bad;
  if (bad) { $("#tinfo").textContent = p ? (side === "BUY" ? "BUY me SL price se neeche aur target upar rakho." : "SELL me SL price se upar aur target neeche rakho.") : ""; return; }
  const cost = (S.pairs.find((q) => q.p === pair)?.cost || .14) / 100, risk = Math.abs(p - a), cr = cost * p / risk, rr = Math.abs(t - p) / risk, m = S.acct.bal * r / 100;
  $("#tinfo").innerHTML = `1:${rr.toFixed(1)}. ${live ? "" : `SL par ${usd(-m * (1 + cr))}, target par +${usd(m * (rr - cr))}. `}Fees risk ka <b class="${cr > S.cfg.maxCostR ? "dn" : ""}">${Math.round(cr * 100)}%</b>${cr > S.cfg.maxCostR ? ": SL chhota hai, fees bhaari padegi." : "."}`;
}
$$("#ticket .side button").forEach((b) => (b.onclick = () => { side = b.dataset.s; $$("#ticket .side button").forEach((q) => q.classList.toggle("on", q === b)); TK.on = 1; auto(); info(); }));
$$("#ticket input").forEach((i) => { i.oninput = () => { TK.touched = 1; info(); }; i.onfocus = () => (TK.on = 1); });
$("#ticket").onsubmit = async (e) => { e.preventDefault(); const d = { pair, side, sl: +$("#tsl").value, tp: +$("#ttp").value, riskPct: +$("#trk").value }; const r = mode === "live" ? await act("live/manual", d, "Card upar aa gaya. Padh kar ijaazat do.") : await act("paper/order", d, `${side} ${pair} paper trade laga`); if (r) { TK.on = 0; TK.touched = 0; pullChart(); } };
/* mode */
$$("#mode button").forEach((b) => (b.onclick = async () => { const on = b.dataset.m === "live"; if (on === S.live.on) return; if (on && !S.live.connected) { go("set"); toast("Pehle Shark Exchange ki API key jodo", 1); return; } await act("live/on", { on }, on ? "Asli mode chalu. Har order se pehle aapse poochunga." : "Paper mode"); if (on) $("#trk").value = S.live.riskPct; info(); }));
$("#stop").onclick = () => ask($("#stop"), "Pakka? Sab band hoga", () => act("live/stop", {}, "Sab roka: asli trade band, order cancel"));

/* ============ trades ============ */
let TR = [], tfl = "liye", topen = null, tsig = "";
const FL = [["liye", "Liye hue"], ["loss", "Sirf loss"], ["skip", "Skip kiye"], ["sab", "Sab"]];
async function tradesUI() {
  const a = S.all, k = S.skip; $("#tsum").innerHTML = a.n ? `<b>${a.n}</b> trade, <b>${Math.round(100 * a.w / a.n)}%</b> jeete, fees kaat kar <b class="${cl(a.R)}">${sg(a.R, 1)}R</b>, sirf fees me <b>${a.fees.toFixed(1)}R</b> gaye${k.n ? `. Skip kiye ${k.n}: ${k.saved} loss se bache, ${k.missed} profit chhoote` : ""}` : "Abhi koi trade band nahi hua.";
  equity(); $("#tfil").innerHTML = FL.map(([q, n]) => `<button data-f="${q}" class="${q === tfl ? "on" : ""}">${n}</button>`).join(""); $$("#tfil button").forEach((b) => (b.onclick = () => { tfl = b.dataset.f; tsig = ""; tradesUI(); }));
  const g = `${S.all.n}|${S.skip.n}|${S.open.map((t) => t.id + t.status)}|${tfl}|${topen}`; if (g === tsig) return; tsig = g; try { TR = (await api("trades")).trades; } catch (e) { return; }
  const cz = Object.fromEntries(S.causes.map((c) => [c.k, c])), rows = TR.filter((t) => (tfl === "sab" ? 1 : tfl === "skip" ? !t.taken : tfl === "loss" ? t.taken && t.R < 0 : t.taken)).slice(0, 150);
  const R = { TP: "Target", SL: "SL", BE: "Cost-to-cost", TIME: "Time poora", HATH: "Aapne band kiya" };
  $("#tlist").innerHTML = rows.length ? `<table><thead><tr><th>Kab</th><th>Pair</th><th class="r">Entry</th><th class="r">Bahar</th><th>Kaise khatam</th><th class="r">Fees</th><th class="r">Natija</th></tr></thead><tbody>${rows.map((t) => `<tr class="t" data-i="${t.id}" tabindex="0"><td class="mu">${dhm(t.t)}</td><td><b class="${t.side === "BUY" ? "up" : "dn"}">${t.side}</b> ${esc(t.pair)}${t.tf ? ` <span class="mu">${t.tf === "60" ? "1H" : t.tf + "m"}${t.kind === "tri" ? " triangle" : ""}</span>` : ""}${t.src === "app" ? ' <span class="mu">(aapka)</span>' : ""}</td><td class="num">${px(t.entry)}</td><td class="num">${px(t.exitPx)}</td><td>${t.status === "CLOSED" ? R[t.exit] || t.exit : t.status === "OPEN" ? "Chal raha hai" : t.status === "PENDING" ? "Entry ka intezar" : `<span class="mu">${esc(t.noWhy || "Entry nahi mili")}</span>`}${t.cause && cz[t.cause] ? `<br><span class="mu">${esc(cz[t.cause].name)}</span>` : ""}</td><td class="num mu">${t.cost != null ? t.cost.toFixed(2) + "R" : ""}</td><td class="num ${cl(t.R)}">${t.R != null ? sg(t.R) + "R" : ""}${t.taken && t.R != null ? `<br><span style="font-size:15px">${usd(t.pnl)}</span>` : ""}</td></tr>${topen === t.id ? `<tr class="ex"><td></td><td colspan="6">${t.taken ? "Kyun liya" : "Kyun nahi liya"}: ${esc(t.why)}. ${t.status === "CLOSED" ? `Sabse zyada ${t.mfe.toFixed(1)}R profit tak gaya, ${t.mae.toFixed(1)}R ulta gaya. ` : ""}${t.cause && cz[t.cause] ? esc(cz[t.cause].txt) : t.R < 0 && t.status === "CLOSED" ? "Loss ki wajah ki jaanch chal rahi hai (24 candle tak dekhta hoon)." : ""}</td></tr>` : ""}`).join("")}</tbody></table>` : `<p class="mu">${tfl === "loss" ? "Koi loss nahi." : "Yahan abhi kuch nahi. Cockpit se paper trade lagao ya agle signal ka intezar karo."}</p>`;
  $$("tr.t").forEach((r) => { r.onclick = () => { topen = topen === r.dataset.i ? null : r.dataset.i; tradesUI(); }; r.onkeydown = (e) => e.key === "Enter" && r.onclick(); });
}
let eqm = null; function equity() {
  const [x, w, h] = fit($("#eq")), d = S.curve; x.clearRect(0, 0, w, h); if (d.length < 2) { x.fillStyle = C.mist; x.font = "16px Sofia"; x.fillText("Pehla trade band hote hi yahan balance ki line banegi.", 0, h / 2); return; }
  const v = d.map((p) => p[1]), lo = Math.min(...v, S.acct.start), hi = Math.max(...v, S.acct.start), pd = (hi - lo) * .1 || 1, PR = 74, X = (i) => i / (d.length - 1) * (w - PR), Y = (q) => h - 8 - (q - lo + pd) / (hi - lo + 2 * pd) * (h - 16), col = v[v.length - 1] >= S.acct.start ? C.up : C.down;
  x.strokeStyle = C.reef; x.setLineDash([3, 5]); x.beginPath(); x.moveTo(0, Y(S.acct.start)); x.lineTo(w - PR, Y(S.acct.start)); x.stroke(); x.setLineDash([]); x.font = `16px ${F}`; x.textBaseline = "middle"; x.fillStyle = C.mist; if (Math.abs(Y(S.acct.start) - Y(v[v.length - 1])) > 18) x.fillText(px(S.acct.start), w - PR + 10, Y(S.acct.start));
  x.beginPath(); d.forEach((p, i) => (i ? x.lineTo(X(i), Y(p[1])) : x.moveTo(X(i), Y(p[1])))); x.strokeStyle = col; x.lineWidth = 2; x.lineJoin = "round"; x.stroke(); x.lineTo(w - PR, Y(S.acct.start)); x.lineTo(0, Y(S.acct.start)); x.fillStyle = alpha(col, .1); x.fill(); x.fillStyle = C.foam; x.font = `600 18px ${F}`; x.fillText(px(v[v.length - 1]), w - PR + 10, Y(v[v.length - 1])); x.beginPath(); x.fillStyle = col; x.arc(w - PR, Y(v[v.length - 1]), 4, 0, 7); x.fill();
  const t = $("#eqtip"); if (eqm != null && eqm < w - PR) { const i = Math.round(eqm / (w - PR) * (d.length - 1)); x.strokeStyle = alpha(C.mist, .6); x.lineWidth = 1; x.beginPath(); x.moveTo(X(i), 0); x.lineTo(X(i), h); x.stroke(); t.hidden = false; t.innerHTML = `${dhm(d[i][0])}<br><b class="num">${usd(d[i][1])}</b>`; t.style.left = Math.min(X(i) + 10, w - 150) + "px"; t.style.top = "6px"; } else t.hidden = true;
}
$(".eqbox").onpointermove = (e) => { eqm = e.offsetX; equity(); }; $(".eqbox").onpointerleave = () => { eqm = null; equity(); };

/* ============ seekh ============ */
let sk = ""; function seekhUI() {
  const key = JSON.stringify([S.causes, S.sugg, S.rules, S.tags, S.learn]); if (key === sk) return; sk = key;
  const m = Math.max(1, ...S.causes.map((c) => c.n)), tot = S.causes.reduce((a, c) => a + c.n, 0);
  $("#causes").innerHTML = S.causes.length ? S.causes.map((c) => `<div class="cz"><div><span>${esc(c.name)}</span><span>${c.n} loss (${Math.round(100 * c.n / tot)}%)</span></div><div class="b"><i data-w="${100 * c.n / m}"></i></div><p>${esc(c.txt)}</p></div>`).join("") : `<p class="mu">Har loss ke baad main 24 candle aur dekhta hoon: SL chhota tha, trend ulta tha, ya fees kha gayi. Pehli jaanch poori hote hi yahan dikhegi.</p>`; setTimeout(() => $$("#causes i").forEach((i) => (i.style.width = i.dataset.w + "%")), 40);
  $("#sugg").innerHTML = S.sugg.length ? S.sugg.map((s) => `<div class="sg"><b>${esc(s.title)}</b><p>${esc(s.why)}</p><button class="y" data-y="${esc(s.id)}">Lagao</button><button data-n="${esc(s.id)}">Abhi nahi</button></div>`).join("") : `<p class="mu">Abhi koi pakka sujhav nahi. Main har trade ko 4 aur tareekon se bhi chupchap chala kar dekhta hoon (bada SL, chhota aur bada target, cost-to-cost). 20 trade par farak saaf ho tabhi sujhav dunga.</p>`;
  $$("#sugg [data-y]").forEach((b) => (b.onclick = () => act("sugg", { id: b.dataset.y, ok: true }, "Sujhav laga diya. Agle trade se chalega."))); $$("#sugg [data-n]").forEach((b) => (b.onclick = () => act("sugg", { id: b.dataset.n }, "Theek hai, 3 din baad dekhenge")));
  $("#rules").innerHTML = S.rules.length ? S.rules.map((r) => `<div class="ru"><div>${esc(cap(r.name))}<br><small>${r.by === "aap" ? "Aapne lagaya" : r.n ? `${r.n} trade, ausat ${sg(r.R / r.n)}R` : "Pichhli research se, saboot jod raha hoon"}</small></div><b class="${r.v === "skip" ? "dn" : "up"}">${r.v === "skip" ? "Mat lo" : "Size badhao"}</b><button class="x" data-r="${esc(r.tag)}" data-v="${r.by === "aap" ? "auto" : "off"}">Hatao</button></div>`).join("") : `<p class="mu">Koi rule nahi laga.</p>`; $$("#rules .x").forEach((b) => (b.onclick = () => act("rule", { tag: b.dataset.r, v: b.dataset.v }, "Rule hataya")));
  const tg = S.tags.filter((t) => !t.tag.startsWith("side:") && t.n >= 3).sort((a, b) => b.avg - a.avg), mx = Math.max(1, ...tg.map((t) => Math.abs(t.avg) + t.se));
  $("#tags").innerHTML = tg.length ? tg.map((t) => { const P = (v) => 50 + v / mx * 48, c = t.avg - t.se > 0 ? C.up : t.avg + t.se < 0 ? C.down : C.mist; return `<div class="tg" title="${t.w} jeete, ${t.n - t.w} haare"><span>${esc(t.tag.startsWith("pair:") ? t.tag.slice(5) : cap(t.name))}</span><svg><line x1="50%" x2="50%" y1="0" y2="22" stroke="${C.reef}"/><line x1="${P(t.avg - t.se)}%" x2="${P(t.avg + t.se)}%" y1="11" y2="11" stroke="${c}" stroke-width="2" stroke-linecap="round"/><circle cx="${P(t.avg)}%" cy="11" r="5" fill="${c}"/></svg><span class="num">${sg(t.avg)}R <span class="mu">/ ${t.n}</span></span></div>`; }).join("") : `<p class="mu">3 trade band hote hi record banna shuru hoga.</p>`;
  $("#learn").innerHTML = S.learn.length ? S.learn.map((l) => `<div class="le"><time>${dhm(l.t)}</time><span>${esc(l.txt)}</span></div>`).join("") : `<p class="mu">Rule badalte hi yahan likhunga. Ek rule badalne ke liye kam se kam 12 trade ka saboot chahiye.</p>`;
}
function reportUI() { $("#rhour").textContent = S.hourly?.text || "Har ghante yahan aur Telegram par aati hai."; $("#reve").textContent = S.report?.text || "Raat 9 baje banegi."; }

/* ============ settings ============ */
let setK = ""; const row = (t, d, el) => `<div class="fr"><span>${t}</span>${el}<small>${d}</small></div>`;
function setUI() {
  const L = S.live, k = JSON.stringify([L.connected, L.err, L.asset, L.ready, L.lock, S.cfg, L.lev, L.riskPct, L.dayLossPct, L.maxOpen, L.needPaper, S.conn.bars != null && S.conn.bars < 240, S.conn.contracts]); if (k === setK || (document.activeElement?.closest?.("#v-set") && document.activeElement.tagName === "INPUT" && setK)) return; setK = k;
  const ready = `<h2>Agent ke asli trade ka taala</h2><p class="hint">Teeno poore hone par hi agent asli trade ki ijaazat maangega. Aapka khud ka trade is taale se nahi rukta.</p>${L.ready.checks.map((c) => `<div class="ck"><span>${esc(c.k)}</span><b class="${c.ok ? "up" : "mu"}">${esc(c.v)}</b><i style="--p:${c.p * 100}%;--c:${c.ok ? C.up : C.ghost}"></i></div>`).join("")}`;
  $("#sshark").innerHTML = (L.connected ? `<div class="box"><p><b class="up">Juda hua hai.</b> ${L.wallet ? `Balance ${cur(L.wallet.wallet, L.wallet.asset)}, istemaal ke liye ${cur(L.wallet.free, L.wallet.asset)}.` : ""}</p>${L.err ? `<p class="dn">${esc(L.err)}</p>` : ""}<p style="margin-top:10px"><button class="x" id="dis">Key hatao</button></p></div>` : `<form class="box" id="cf"><ol><li>Shark Exchange me login karke API section kholo aur nayi key banao.</li><li>Permission sirf trade ki do. <b class="dn">Withdraw ki permission kabhi mat do.</b></li><li>Key aur secret yahan daalo. Ye sirf is PC par, Windows ke taale me rehte hain.</li></ol><label>API key<input id="ak" type="password" autocomplete="off" spellcheck="false"></label><label>API secret<input id="as" type="password" autocomplete="off" spellcheck="false"></label><button class="go">Jodo aur balance dekho</button></form>`) + ready;
  const f = $("#cf"); if (f) f.onsubmit = async (e) => { e.preventDefault(); const b = $(".go", f); b.disabled = true; b.textContent = "Jod raha hoon..."; const r = await act("live/connect", { key: $("#ak").value, secret: $("#as").value }, "Shark Exchange jud gaya"); $("#as").value = ""; if (r) { document.activeElement.blur(); setK = ""; setUI(); } else { b.disabled = false; b.textContent = "Jodo aur balance dekho"; } };
  if ($("#dis")) $("#dis").onclick = () => ask($("#dis"), "Pakka hatao?", () => act("live/disconnect", {}, "Key hata di"));
  const num = (id, v, a, z, st) => `<input type="number" data-k="${id}" value="${v}" min="${a}" max="${z}" step="${st}">`, chk = (id, v) => `<input type="checkbox" data-k="${id}" ${v ? "checked" : ""}>`, H = L.hard, Z = S.cfgLim;
  $("#slive").innerHTML = row("Margin", "Shark me kaunsa balance use ho", `<select data-k="asset"><option ${L.asset === "INR" ? "selected" : ""}>INR</option><option ${L.asset === "USDT" ? "selected" : ""}>USDT</option></select>`) + row("Har trade me risk %", `SL lage to balance ka itna jaye. Zyada se zyada ${H.riskPct[1]}%`, num("riskPct", L.riskPct, ...H.riskPct, .1)) + row("Din ki loss limit %", "Itna loss hote hi kal tak asli trade par taala", num("dayLossPct", L.dayLossPct, ...H.dayLossPct, .5)) + row("Ek saath khule trade", "Isse zyada asli trade nahi", num("maxOpen", L.maxOpen, ...H.maxOpen, 1)) + row("Leverage", `Zyada se zyada ${H.lev[1]}x. Kam leverage matlab liquidation door`, num("lev", L.lev, ...H.lev, 1)) + row("Pehle kitne paper trade", "Agent ke asli trade ka taala khulne se pehle", num("needPaper", L.needPaper, ...H.needPaper, 10));
  const c = S.cfg; $("#scfg").innerHTML = row("App khud signal nikale", "9/21 EMA ke niyam app ke andar. Chrome band ho tab bhi chalta hai, candle band hone par", chk("own", c.own)) + row("5m ke signal", "Sabse zyada signal, par fees ka hissa sabse bada", chk("tf5", c.tf5)) + row("15m ke signal", "Beech ka rasta", chk("tf15", c.tf15)) + row("1H ke signal", "Kam signal, fees ka asar sabse kam", chk("tf60", c.tf60)) + row("Paper risk %", "Har paper trade me balance ka kitna", num("riskPct", c.riskPct, ...Z.riskPct, .1)) + row("Target", "Risk ka kitna guna (2 matlab 1:2)", num("rr", c.rr, ...Z.rr, .5)) + row("SL kitna guna", "1 matlab signal wala SL, 1.5 matlab dedh guna bada", num("slMult", c.slMult, ...Z.slMult, .1)) + row("1:1 par SL ko entry par lao", "Cost-to-cost wala niyam", chk("be", c.be)) + row("Fees ki limit", "Fees risk ke itne hisse se zyada ho to trade nahi (0.35 matlab 35%)", num("maxCostR", c.maxCostR, ...Z.maxCostR, .05)) + row("Taker fee %", S.conn.contracts ? "Shark ki asli fee mil rahi hai, wahi lag rahi hai" : "Shark ki fee na mile to ye maani jayegi. GST alag se judta hai", num("takerPct", c.takerPct, ...Z.takerPct, .01)) + row("Ek taraf ke trade", "BTC, ETH, SOL jaise ek saath chalte hain, isliye limit", num("maxSame", c.maxSame, ...Z.maxSame, 1)) + row("Din ki loss limit (R)", "Itne R loss ke baad aaj naya trade nahi", num("dayStopR", c.dayStopR, ...Z.dayStopR, 1)) + row("Awaaz", "Signal, ijaazat aur trade band hone par", chk("sound", c.sound)) + row("Animation", "PC slow lage to band karo", chk("motion", c.motion));
  for (const [id, p] of [["#slive", "live/cfg"], ["#scfg", "cfg"]]) $$(id + " [data-k]").forEach((i) => (i.onchange = async () => { const r = await act(p, { [i.dataset.k]: i.type === "checkbox" ? i.checked : i.value }, "Setting save hui"); if (!r) { setK = ""; i.blur(); setUI(); } document.body.classList.toggle("calm", !S.cfg.motion); }));
  const on = S.conn.bars != null && S.conn.bars < 240; $("#sext").innerHTML = row(on ? "Signal padh rahi hai" : "Ruki hui hai", "Chrome extension jo TradingView se BUY/SELL signal padhta hai. Badlav 1 minute me lagta hai", `<button class="x" id="exb">${on ? "Pause karo" : "Chalu karo"}</button>`); $("#exb").onclick = () => act("ext", { on: !on }, on ? "1 minute me ruk jayega" : "1 minute me chalu ho jayega");
  $("#sapp").innerHTML = row("Version", "Update khud aata hai. Asli mode me aapse pooch kar lagta hai", `<b style="justify-self:end">${esc(S.version)}</b>`) + row("Paper account zero se shuru", "Balance wapas start par. Seekha hua rahega", `<button class="x" id="prs">Reset</button>`); $("#prs").onclick = () => ask($("#prs"), "Pakka reset?", () => act("paper/reset", { start: 10000 }, "Paper account $10,000 se shuru"));
}
function go(v) { view = v; $$("#nav button").forEach((b) => b.classList.toggle("on", b.dataset.v === v)); $$(".view").forEach((m) => m.classList.toggle("on", m.id === "v-" + v)); sk = setK = tsig = ""; if (S) draw(S); if (v === "cockpit") pullChart(); }
$$("#nav button").forEach((b) => (b.onclick = () => go(b.dataset.v)));
document.addEventListener("keydown", (e) => { if (/INPUT|SELECT/.test(e.target.tagName) || e.ctrlKey || e.altKey) return; const i = "12345".indexOf(e.key); if (i >= 0) go(["cockpit", "trades", "seekh", "report", "set"][i]); });
addEventListener("resize", () => view === "trades" && S && equity());
requestAnimationFrame(frame); pull().then(() => S && document.body.classList.toggle("calm", !S.cfg.motion));
setInterval(() => !document.hidden && pull(), 2000); setInterval(() => !document.hidden && pullChart(), 5000); document.addEventListener("visibilitychange", () => { if (!document.hidden) { pull(); pullChart(); } });
