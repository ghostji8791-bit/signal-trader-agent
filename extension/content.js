// TradingView tab ke andar chhoti si "LIVE" patti
(function () {
  if (window.__signalAgentBar) return;
  window.__signalAgentBar = true;
  // update ke baad purani patti/bridge hata do
  for (const id of ["sa-bar", "sa-bridge", "sa-style"]) { const old = document.getElementById(id); if (old) old.remove(); }

  const bar = document.createElement("div");
  bar.id = "sa-bar";
  bar.innerHTML = `
    <span id="sa-dot"></span>
    <span id="sa-text">Signal Agent</span>
    <button id="sa-toggle" title="Agent ko roko / chalao">Pause</button>
    <button id="sa-min" title="Chhota karo">–</button>`;
  const css = document.createElement("style");
  css.id = "sa-style";
  css.textContent = `
    #sa-bar{position:fixed;left:64px;bottom:44px;z-index:2147483647;display:flex;align-items:center;gap:6px;
      background:rgba(20,22,30,.88);color:#fff;font:12px/1.2 Segoe UI,Arial,sans-serif;padding:5px 8px;border-radius:14px;
      box-shadow:0 2px 8px rgba(0,0,0,.3);max-width:460px;user-select:none}
    #sa-bar.min #sa-text,#sa-bar.min #sa-toggle{display:none}
    #sa-dot{width:9px;height:9px;border-radius:50%;background:#26c281;flex:none}
    #sa-bar.off #sa-dot{background:#e53935}
    #sa-bar.busy #sa-dot{background:#ffb300;animation:sa-blink 1s infinite}
    @keyframes sa-blink{50%{opacity:.3}}
    #sa-text{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    #sa-bar button{background:#2962ff;color:#fff;border:0;border-radius:8px;padding:2px 8px;font-size:11px;cursor:pointer}
    #sa-bar.off #sa-toggle{background:#26a65b}
    #sa-min{background:#555!important}`;
  document.documentElement.appendChild(css);
  document.documentElement.appendChild(bar);

  const $ = (id) => bar.querySelector(id);

  async function render() {
    const { cfg = {}, status = {}, lastWatchlist = [] } = await chrome.storage.local.get(["cfg", "status", "lastWatchlist"]);
    const on = cfg.enabled !== false;
    const n = (cfg.useWatchlist !== false && lastWatchlist.length) ? lastWatchlist.length : ((cfg.symbols || []).length || 8);
    bar.classList.toggle("off", !on);
    bar.classList.toggle("busy", on && status.mode === "busy");
    $("#sa-toggle").textContent = on ? "Pause" : "Chalu karo";
    let text = on ? `Agent LIVE – ${n} pairs dekh raha hai` : "Agent BAND hai";
    if (on && status.text) text += ` · ${status.text}`;
    $("#sa-text").textContent = text;
  }

  $("#sa-toggle").onclick = async () => {
    const { cfg = {} } = await chrome.storage.local.get("cfg");
    await chrome.storage.local.set({ cfg: { ...cfg, enabled: cfg.enabled === false } });
  };
  $("#sa-min").onclick = () => {
    bar.classList.toggle("min");
    $("#sa-min").textContent = bar.classList.contains("min") ? "+" : "–";
  };

  chrome.storage.onChanged.addListener(render);
  render();
})();

// ================= Claude bridge =================
// Agent ka haal page me chhupa kar likho, taaki Claude (side panel) padh sake,
// aur Claude se aaye chhote commands (check / pause / resume / report) agent tak pahunchao.
(function () {
  if (window.__signalAgentBridge) return;
  window.__signalAgentBridge = true;
  const box = document.createElement("div");
  box.id = "sa-bridge";
  box.style.display = "none";
  document.documentElement.appendChild(box);

  function stats(list) {
    const done = list.filter((e) => e.result && !e.result.expired);
    const wins = done.filter((e) => e.result.win).length;
    return { signals: list.length, results: done.length, wins, rate: done.length ? Math.round((wins * 100) / done.length) : null };
  }

  async function write() {
    const s = await chrome.storage.local.get(["cfg", "status", "lastRound", "logs", "journal", "lastWatchlist", "pendingForm", "book"]);
    const cfg = s.cfg || {};
    const j = s.journal || [];
    const short = (x) => (x || "").split(":").pop();
    const pairs = {};
    for (const e of j) { const k = short(e.sym); (pairs[k] = pairs[k] || []).push(e); }
    const state = {
      updated: new Date().toISOString(),
      enabled: cfg.enabled !== false,
      status: s.status || {},
      lastRound: s.lastRound ? new Date(s.lastRound).toISOString() : null,
      pairs: (cfg.useWatchlist !== false && (s.lastWatchlist || []).length ? s.lastWatchlist : cfg.symbols) || [],
      settings: { signalCandle: cfg.signalCandle !== false, muteWeak: !!cfg.muteWeak, smallSignals: !!cfg.smallSignals, whatsapp: !!(cfg.waPhone && cfg.waEnabled !== false) },
      overall: stats(j),
      today: stats(j.filter((e) => new Date(e.t).toDateString() === new Date().toDateString())),
      byPair: Object.fromEntries(Object.entries(pairs).map(([k, v]) => [k, stats(v)])),
      waitingConfirm: Object.values(s.pendingForm || {}),
      learnedSL: cfg.learned || null, slLearn: cfg.slLearn !== false,
      rule: { look: cfg.ruleLook ?? 5, slBuf: cfg.ruleSlBuf ?? 0.1, entryBuf: cfg.ruleEntryBuf ?? 0.02, within: cfg.entryWithin ?? 3 },
      sl: { mode: cfg.slMode || "rule", lookback: cfg.slLookback ?? 10, buffer: cfg.slBuffer ?? 0, atr: cfg.slAtr ?? 1.5,
        points: cfg.slPoints ?? 5, pointsPair: cfg.slPointsPair || {}, rr: cfg.rr ?? 2, maxHours: cfg.tradeMaxHours ?? 8 },
      openTrades: j.filter((e) => e.sl && !e.result).map((e) => ({ pair: short(e.sym), side: e.side, entry: e.entry, sl: e.sl, tp: e.tp, time: new Date(e.t).toISOString() })),
      recentSignals: j.slice(-30).map((e) => ({ pair: short(e.sym), side: e.side, price: e.price, time: new Date(e.t).toISOString(),
        trend: e.trend, strength: e.strength, sl: e.sl, tp: e.tp, result: e.result })),
      recentLog: (s.logs || []).slice(-40),
      bookToday: Object.values(s.book || {}).filter((r) => r.day === (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })())
        .map((r) => ({ p: r.pair, s: r.side, t: r.t, o: r.outcome, R: r.R, e: r.entered, rs: r.research ? { te: r.research.toEntry, opp: r.research.oppR, slb: r.research.slBroke, late: r.research.late, done: r.research.done } : null, wick: r.shape ? r.shape.oppPct : null }))
    };
    box.dataset.state = JSON.stringify(state);
  }

  chrome.storage.onChanged.addListener(write);
  write();

  window.addEventListener("message", async (ev) => {
    const m = ev.data;
    if (!m || m.source !== "claude-signal-agent" || ev.source !== window) return;
    const reply = (data) => window.postMessage({ source: "signal-agent-reply", id: m.id, ...data }, "*");
    try {
      if (m.cmd === "pause" || m.cmd === "resume") {
        const { cfg = {} } = await chrome.storage.local.get("cfg");
        await chrome.storage.local.set({ cfg: { ...cfg, enabled: m.cmd === "resume" } });
        reply({ ok: true, text: m.cmd === "resume" ? "Agent chalu" : "Agent ruka" });
      } else if (m.cmd === "check") {
        chrome.runtime.sendMessage({ type: "runNow" });
        reply({ ok: true, text: "Check shuru" });
      } else if (m.cmd === "set") {
        chrome.runtime.sendMessage({ type: "setting", text: m.text }, (r) => reply({ ok: r && r.ok, text: r && r.text }));
      } else if (m.cmd === "settings") {
        chrome.runtime.sendMessage({ type: "settings" }, (r) => reply({ ok: true, text: r && r.text }));
      } else if (m.cmd === "cleanup") {
        chrome.runtime.sendMessage({ type: "cleanup" }, (r) => reply({ ok: !!(r && r.ok), text: r && r.text }));
      } else if (m.cmd === "report") {
        chrome.runtime.sendMessage({ type: "report" }, (r) => reply({ ok: true, text: r && r.text }));
      } else {
        reply({ ok: false, text: "Ye command nahi pata: " + m.cmd });
      }
    } catch (e) { reply({ ok: false, text: String(e) }); }
  });
})();

// ================= BIAS PANEL (v5.2) =================
// Aapke chart par: har pair ka 1D/4H/1H/15m trend ek table me, paper trader, shaam ki report.
// Pair par click = aapka chart us pair par chala jayega. Box kheench sakte ho, chhota kar sakte ho; jagah yaad rehti hai.
(function () {
  if (window.__signalAgentBias2) return;
  window.__signalAgentBias2 = true;
  for (const id of ["sa-bias", "sa-bias2"]) { const o = document.getElementById(id); if (o) o.remove(); }
  const box = document.createElement("div");
  box.id = "sa-bias2";
  box.innerHTML = `
    <div id="sb-h"><span id="sb-title">📊 Bias</span><span id="sb-sum"></span>
      <span class="sb-btns"><button id="sb-min" title="Chhota / bada">–</button></span></div>
    <div id="sb-tabs"><button data-t="bias" class="on">Trend</button><button data-t="paper">Paper</button><button data-t="rep">Report</button>
      <label title="Sirf BUY/SELL wale pair dikhao"><input type="checkbox" id="sb-only"> sirf trade</label></div>
    <div id="sb-body"></div>`;
  const css = document.createElement("style");
  css.textContent = `
  #sa-bias2{position:fixed;right:60px;top:80px;z-index:2147483646;width:360px;background:rgba(19,23,34,.94);color:#d1d4dc;
    font:12px/1.35 -apple-system,Segoe UI,Arial,sans-serif;border:1px solid #2a2e39;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.45)}
  #sb-h{display:flex;align-items:center;gap:8px;padding:6px 8px;cursor:move;border-bottom:1px solid #2a2e39}
  #sb-title{font-weight:600;color:#fff}#sb-sum{flex:1;font-size:11px;color:#9aa}
  #sb-h button,#sb-tabs button{background:#2a2e39;color:#d1d4dc;border:0;border-radius:4px;padding:2px 8px;font-size:11px;cursor:pointer}
  #sb-tabs{display:flex;gap:4px;align-items:center;padding:5px 8px}#sb-tabs button.on{background:#2962ff;color:#fff}
  #sb-tabs label{margin-left:auto;font-size:11px;color:#9aa;cursor:pointer}
  #sb-body{max-height:56vh;overflow:auto;padding:0 6px 6px}
  #sa-bias2.min #sb-tabs,#sa-bias2.min #sb-body{display:none}#sa-bias2.min{width:auto}
  #sa-bias2 table{width:100%;border-collapse:collapse;font:inherit;color:inherit}
  #sa-bias2 td b{color:#fff}
  #sa-bias2 th{font-weight:500;color:#787b86;font-size:10px;text-align:center;padding:3px 2px;position:sticky;top:0;background:#131722}
  #sa-bias2 th:first-child,#sa-bias2 td:first-child{text-align:left}
  #sa-bias2 td{padding:4px 2px;text-align:center;border-top:1px solid #1f2330}
  #sa-bias2 tr.row{cursor:pointer}#sa-bias2 tr.row:hover td{background:#1e222d}
  #sa-bias2 tr.cur td{background:#1a2742}
  .up{color:#26a69a}.dn{color:#ef5350}.fl{color:#787b86}
  .chip{display:inline-block;padding:1px 6px;border-radius:10px;font-size:10.5px;font-weight:600}
  .c-b{background:rgba(38,166,154,.2);color:#26a69a}.c-s{background:rgba(239,83,80,.2);color:#ef5350}.c-m{background:rgba(255,179,0,.15);color:#ffb300}
  .note td{font-size:10.5px;color:#9aa;text-align:left!important;padding:0 2px 4px;border-top:0}
  .sb-k{display:flex;justify-content:space-between;padding:3px 2px;border-top:1px solid #1f2330}
  #sa-bias2 pre{white-space:pre-wrap;margin:6px 2px;font:11px/1.4 -apple-system,Segoe UI,Arial}
  .sb-old{color:#787b86;font-size:10px}`;
  document.documentElement.appendChild(css);
  document.documentElement.appendChild(box);
  const q = (s) => box.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[ch]));
  const ar = (x) => (x > 0 ? '<span class="up">▲</span>' : x < 0 ? '<span class="dn">▼</span>' : '<span class="fl">●</span>');
  const d1 = (d) => (d.dir >= 1 ? '<span class="up" title="' + esc(d.txt) + '">PDH↑</span>' : d.dir <= -1 ? '<span class="dn" title="' + esc(d.txt) + '">PDL↓</span>'
    : d.dir > 0 ? '<span class="up" title="' + esc(d.txt) + '">fake↓</span>' : d.dir < 0 ? '<span class="dn" title="' + esc(d.txt) + '">fake↑</span>' : '<span class="fl" title="' + esc(d.txt) + '">range</span>');
  const chip = (f) => `<span class="chip ${/^BUY/.test(f) ? "c-b" : /^SELL/.test(f) ? "c-s" : "c-m"}">${esc(f.replace(" - ruko", "").replace("(halka)", "·"))}</span>`;
  let ui = { tab: "bias", only: false, min: false, x: null, y: null };
  const cur = () => (document.title.split(" ")[0] || "").toUpperCase();

  function saveUi() { chrome.storage.local.set({ biasUi: ui }); }
  function applyUi() {
    box.classList.toggle("min", !!ui.min); q("#sb-min").textContent = ui.min ? "+" : "–";
    q("#sb-only").checked = !!ui.only;
    box.querySelectorAll("#sb-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.t === ui.tab));
    if (ui.x != null) { box.style.left = Math.min(ui.x, innerWidth - 120) + "px"; box.style.top = Math.min(Math.max(ui.y, 0), innerHeight - 40) + "px"; box.style.right = "auto"; }
  }

  async function render() {
    const { bias = {}, brain, eveningBox } = await chrome.storage.local.get(["bias", "brain", "eveningBox"]);
    const rows = Object.values(bias);
    const nb = rows.filter((r) => /^BUY/.test(r.final)).length, ns = rows.filter((r) => /^SELL/.test(r.final)).length;
    q("#sb-sum").innerHTML = rows.length ? `<span class="up">${nb} BUY</span> · <span class="dn">${ns} SELL</span> · ${rows.length - nb - ns} ruko` : "";
    const B = q("#sb-body");
    if (ui.tab === "bias") {
      if (!rows.length) { B.innerHTML = `<div class="sb-old" style="padding:8px">Bias ban raha hai... pehli baar 10-15 minute.</div>`; return; }
      const rank = (r) => (/^(BUY|SELL)$/.test(r.final) ? 0 : /^(BUY|SELL)/.test(r.final) ? 1 : 2);
      const list = rows.filter((r) => !ui.only || rank(r) < 2).sort((a, b) => rank(a) - rank(b) || Math.abs(b.score) - Math.abs(a.score));
      const c = cur();
      B.innerHTML = `<table><tr><th>Pair</th><th>1D</th><th>4H</th><th>1H</th><th>15m</th><th>Faisla</th></tr>` +
        list.map((r) => {
          const old = Date.now() - r.t > 30 * 60000;
          return `<tr class="row${c && r.pair.toUpperCase() === c ? " cur" : ""}" data-p="${esc(r.pair)}" title="Click: chart par ${esc(r.pair)} kholo">
            <td><b>${esc(r.pair)}</b>${old ? ' <span class="sb-old">(purana)</span>' : ""}</td><td>${d1(r.d)}</td><td>${ar(r.h4.dir)}</td><td>${ar(r.h1.dir)}</td><td>${ar(r.m15.dir)}</td><td>${chip(r.final)}</td></tr>` +
            (r.note ? `<tr class="note"><td colspan="6">👉 ${esc(r.note)}</td></tr>` : "");
        }).join("") + `</table><div class="sb-old" style="padding:4px 2px">PDH↑ kal ka high toota · PDL↓ kal ka low toota · ▲ upar ▼ neeche ● range. Pair par click karo.</div>`;
      B.querySelectorAll("tr.row").forEach((tr) => (tr.onclick = () => chrome.runtime.sendMessage({ type: "gotoPair", pair: tr.dataset.p })));
    } else if (ui.tab === "paper") {
      if (!brain || !brain.ok) { B.innerHTML = `<div class="sb-old" style="padding:8px">🧠 Python trader brain band hai. PC restart karo ya installer dobara chalao.</div>`; return; }
      const pnlCls = brain.todayR >= 0 ? "up" : "dn";
      B.innerHTML = `<div class="sb-k"><span>Balance</span><b>$${brain.bal}</b></div>
        <div class="sb-k"><span>Shuru</span><span>$${brain.start} (${brain.bal >= brain.start ? "+" : ""}${(brain.bal - brain.start).toFixed(0)}$)</span></div>
        <div class="sb-k"><span>Aaj</span><span>${brain.todayN} trade · ${brain.todayW} win · <b class="${pnlCls}">${brain.todayR >= 0 ? "+" : ""}${brain.todayR}R</b></span></div>
        <div style="margin-top:6px;color:#fff">Chalte trade</div>` +
        ((brain.open || []).map((t) => `<div class="sb-k"><span><b class="${t.side === "BUY" ? "up" : "dn"}">${t.side}</b> ${esc(t.pair)} ${t.status === "OPEN" ? "chal raha" : "entry ka intezar"}${t.be ? " · cost-to-cost" : ""}</span><span>E ${t.entry} · SL ${t.sl} · TP ${t.tp}</span></div>`).join("") || `<div class="sb-old">Koi nahi</div>`) +
        `<div style="margin-top:6px;color:#fff">📚 Taaza seekh</div>` + ((brain.learn || []).slice().reverse().map((x) => `<div class="sb-k"><span>${esc(x)}</span></div>`).join("") || `<div class="sb-old">Abhi kuch nahi</div>`) +
        `<div style="margin-top:6px;color:#fff">Rules</div>` + (Object.entries(brain.rules || {}).map(([k, v]) => `<div class="sb-k"><span>${esc(k)}</span><span class="${v === "skip" ? "dn" : "up"}">${v === "skip" ? "mat lo" : "size badhao"}</span></div>`).join("") || "");
    } else {
      const today = new Date().toDateString();
      let t = "";
      if (eveningBox && new Date(eveningBox.t).toDateString() === today) t += eveningBox.text;
      if (brain && brain.lastReport && new Date(brain.lastReport.t * 1000).toDateString() === today) t += (t ? "\n\n" : "") + brain.lastReport.text;
      B.innerHTML = t ? `<pre>${esc(t)}</pre>` : `<div class="sb-old" style="padding:8px">Aaj ki report raat 9 baje yahan aayegi. Telegram par /treport likh kar abhi bhi dekh sakte ho.</div>`;
    }
  }
  q("#sb-min").onclick = () => { ui.min = !ui.min; applyUi(); saveUi(); };
  box.querySelectorAll("#sb-tabs button").forEach((b) => (b.onclick = () => { ui.tab = b.dataset.t; applyUi(); saveUi(); render(); }));
  q("#sb-only").onchange = (e) => { ui.only = e.target.checked; saveUi(); render(); };
  let drag = null;
  q("#sb-h").addEventListener("mousedown", (e) => { if (e.target.tagName === "BUTTON") return; const r = box.getBoundingClientRect(); drag = [e.clientX - r.left, e.clientY - r.top]; e.preventDefault(); });
  window.addEventListener("mousemove", (e) => { if (!drag) return; ui.x = e.clientX - drag[0]; ui.y = e.clientY - drag[1]; applyUi(); });
  window.addEventListener("mouseup", () => { if (drag) { drag = null; saveUi(); } });
  chrome.storage.onChanged.addListener((ch) => { if (ch.bias || ch.eveningBox || ch.brain) render(); });
  let lastCur = cur();
  new MutationObserver(() => { const c2 = cur(); if (c2 !== lastCur) { lastCur = c2; render(); } }).observe(document.querySelector("title") || document.head, { childList: true, subtree: true, characterData: true });
  chrome.storage.local.get("biasUi").then(({ biasUi }) => { if (biasUi) ui = { ...ui, ...biasUi }; applyUi(); render(); });
})();
