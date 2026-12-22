// ===== Python "Trader brain" se baat (aapke PC par http://127.0.0.1:8765) =====
// Brain na chal raha ho to kuch nahi hota - extension pehle jaisa kaam karta rahega.
const BRAIN = "http://127.0.0.1:8765";
async function brainPost(obj) {
  try {
    const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 2500);
    await fetch(BRAIN + "/ev", { method: "POST", body: JSON.stringify(obj), headers: { "Content-Type": "application/json" }, signal: ac.signal });
    clearTimeout(tm);
    return true;
  } catch (e) { return false; }
}
async function brainGet(path) {
  try {
    const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 2500);
    const r = await (await fetch(BRAIN + path, { signal: ac.signal })).json();
    clearTimeout(tm);
    return r;
  } catch (e) { return null; }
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
