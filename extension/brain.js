// ===== Python "Trader brain" se baat (aapke PC par http://127.0.0.1, port neeche ki list me se) =====
// Brain na chal raha ho to kuch nahi hota - extension pehle jaisa kaam karta rahega.
const BPORTS = [8765, 8791, 18765, 28765, 38765, 47865];
let bUrl = null, bMiss = 0;
async function bFetch(url, opt, ms) { const ac = new AbortController(), tm = setTimeout(() => ac.abort(), ms); try { return await fetch(url, { ...opt, signal: ac.signal }); } finally { clearTimeout(tm); } }
// Pehle pehchaan: port par sach me Signal Trader hi hai, koi doosra program nahi (Telegram / GitHub token galat jagah na jaye)
async function brainUrl() {
  if (bUrl) return bUrl; if (Date.now() - bMiss < 15000) return null;
  const one = async (p) => { const r = await bFetch(`http://127.0.0.1:${p}/ping`, {}, 4000), j = await r.json(); if (!r.ok || j.app !== "signal-trader") throw 0; return `http://127.0.0.1:${p}`; };
  try { return (bUrl = await Promise.any(BPORTS.map(one))); } catch (e) { /* koi nahi mila */ }
  bMiss = Date.now(); return null;
}
async function brainPost(obj) {
  if (obj.token) bUrl = null;          // token bhejne se pehle har baar pehchaan
  for (let i = 0; i < 2; i++) {
    const u = await brainUrl(); if (!u) return false;
    try { return (await bFetch(u + "/ev", { method: "POST", body: JSON.stringify(obj), headers: { "Content-Type": "application/json" } }, 4000)).ok; } catch (e) { bUrl = null; }
  }
  return false;
}
async function brainGet(path) {
  const u = await brainUrl(); if (!u) return null;
  try { return await (await bFetch(u + path, {}, 4000)).json(); } catch (e) { bUrl = null; return null; }
}
async function brainHello(c) { return brainPost({ type: "hello", token: c.token, chatId: c.chatId }); }
async function brainPull() {
  const s = await brainGet("/state");
  // Desktop app ka "Chalu karo / Pause karo" button
  if (s && s.extCmd) {
    const { extCmdId } = await chrome.storage.local.get("extCmdId");
    if (extCmdId !== s.extCmd.id) {
      await chrome.storage.local.set({ extCmdId: s.extCmd.id });
      if (Date.now() / 1000 - s.extCmd.id < 600) { await setCfg({ enabled: s.extCmd.cmd === "resume" }); await log("Desktop app se: " + s.extCmd.cmd); }
    }
  }
  await chrome.storage.local.set({ brain: s ? { ...s, ok: true, at: Date.now() } : { ok: false, at: Date.now() } });
}
async function brainText(cmd) {
  const r = await brainGet("/text?cmd=" + encodeURIComponent(cmd));
  return r ? r.text : "🧠 Trader brain (Python) abhi nahi chal raha. PC par 'SignalTrader' install karo ya PC restart karo.";
}
