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
      } else if (m.cmd === "report") {
        chrome.runtime.sendMessage({ type: "report" }, (r) => reply({ ok: true, text: r && r.text }));
      } else {
        reply({ ok: false, text: "Ye command nahi pata: " + m.cmd });
      }
    } catch (e) { reply({ ok: false, text: String(e) }); }
  });
})();

// ================= BIAS BOX (v5.0) =================
// Chart par ek chhota box: har pair ka 1D/4H/1H/15m trend, aur shaam ko "aaj kya seekha".
(function () {
  if (window.__signalAgentBias) return;
  window.__signalAgentBias = true;
  const old = document.getElementById("sa-bias"); if (old) old.remove();
  const box = document.createElement("div");
  box.id = "sa-bias";
  box.innerHTML = `<div id="sa-bh"><b>📊 Bias (1D·4H·1H·15m)</b><span><button id="sa-bl">Seekh</button><button id="sa-bm">–</button></span></div>
    <div id="sa-bb"></div><div id="sa-br"></div><pre id="sa-bs"></pre>`;
  const css = document.createElement("style");
  css.textContent = `#sa-bias{position:fixed;right:60px;top:80px;z-index:2147483646;width:330px;max-height:70vh;overflow:auto;
    background:rgba(20,22,30,.92);color:#eee;font:12px/1.35 Segoe UI,Arial,sans-serif;border-radius:10px;box-shadow:0 2px 10px rgba(0,0,0,.4)}
    #sa-bh{display:flex;justify-content:space-between;align-items:center;padding:6px 8px;background:#2a2e39;border-radius:10px 10px 0 0;cursor:move}
    #sa-bh button{background:#555;color:#fff;border:0;border-radius:6px;padding:1px 7px;margin-left:4px;font-size:11px;cursor:pointer}
    #sa-bb,#sa-br{padding:4px 8px}#sa-br{border-top:1px solid #444}#sa-bias.min #sa-bb,#sa-bias.min #sa-bs,#sa-bias.min #sa-br{display:none}
    .sa-r{border-bottom:1px solid #333;padding:4px 0}.sa-b{color:#26c281;font-weight:bold}.sa-s{color:#ef5350;font-weight:bold}.sa-m{color:#ffb300;font-weight:bold}
    .sa-n{color:#9ab;font-size:11px}#sa-bs{display:none;white-space:pre-wrap;margin:0;padding:6px 8px;border-top:1px solid #444;font:11px/1.35 Segoe UI,Arial}
    #sa-bias.seekh #sa-bs{display:block}`;
  document.documentElement.appendChild(css);
  document.documentElement.appendChild(box);
  const q = (s) => box.querySelector(s);
  const ar = (x) => (x > 0 ? "⬆" : x < 0 ? "⬇" : "↔");
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  let autoOpened = false;
  async function render() {
    const { bias = {}, eveningBox, brain } = await chrome.storage.local.get(["bias", "eveningBox", "brain"]);
    if (brain && brain.ok) {
      const op = (brain.open || []).map((t) => `${esc(t.pair)} ${t.side} ${t.status === "OPEN" ? "chal raha" : "entry ka intezar"}${t.be ? " (cost-to-cost)" : ""}`).join("<br>");
      q("#sa-br").innerHTML = `<b>🧠 Paper trader</b> · $${brain.bal} · aaj ${brain.todayN} trade, ${brain.todayW} win, ${brain.todayR >= 0 ? "+" : ""}${brain.todayR}R
        ${op ? `<div class="sa-n">${op}</div>` : ""}${(brain.learn || []).length ? `<div class="sa-n">📚 ${esc(brain.learn[brain.learn.length - 1])}</div>` : ""}`;
    } else q("#sa-br").innerHTML = `<div class="sa-n">🧠 Python trader brain band hai</div>`;
    const rows = Object.values(bias);
    q("#sa-bb").innerHTML = rows.length ? rows.map((r) => {
      const cl = /^BUY/.test(r.final) ? "sa-b" : /^SELL/.test(r.final) ? "sa-s" : "sa-m";
      const age = Math.round((Date.now() - r.t) / 60000);
      return `<div class="sa-r"><b>${esc(r.pair)}</b> → <span class="${cl}">${esc(r.final)}</span>
        <div class="sa-n">1D: ${esc(r.d.txt)} · 4H ${ar(r.h4.dir)} · 1H ${ar(r.h1.dir)} · 15m ${ar(r.m15.dir)} · ${age}m pehle</div>
        ${r.note ? `<div class="sa-n">👉 ${esc(r.note)}</div>` : ""}</div>`;
    }).join("") : `<div class="sa-n">Bias ban raha hai... (pehli baar 10-15 minute)</div>`;
    const today = new Date().toDateString();
    if (eveningBox && new Date(eveningBox.t).toDateString() === today) {
      q("#sa-bs").textContent = "🧠 AAJ KI REPORT\n\n" + eveningBox.text + (brain && brain.lastReport && new Date(brain.lastReport.t * 1000).toDateString() === today ? "\n\n" + brain.lastReport.text : "");
      if (!autoOpened) { autoOpened = true; box.classList.add("seekh"); box.classList.remove("min"); }
    } else q("#sa-bs").textContent = "Shaam ki report abhi nahi bani. Report ke time ye yahan khud aa jayegi.";
  }
  q("#sa-bm").onclick = () => { box.classList.toggle("min"); q("#sa-bm").textContent = box.classList.contains("min") ? "+" : "–"; };
  q("#sa-bl").onclick = () => box.classList.toggle("seekh");
  // box ko kheench kar kahin bhi rakh sakte ho
  let drag = null;
  q("#sa-bh").addEventListener("mousedown", (e) => { if (e.target.tagName === "BUTTON") return; const r = box.getBoundingClientRect(); drag = [e.clientX - r.left, e.clientY - r.top]; });
  window.addEventListener("mousemove", (e) => { if (!drag) return; box.style.left = e.clientX - drag[0] + "px"; box.style.top = e.clientY - drag[1] + "px"; box.style.right = "auto"; });
  window.addEventListener("mouseup", () => { drag = null; });
  chrome.storage.onChanged.addListener((ch) => { if (ch.bias || ch.eveningBox || ch.brain) render(); });
  render();
})();
