const $ = (id) => document.getElementById(id);

async function load() {
  const { cfg = {}, logs = [], lastWatchlist = [] } = await chrome.storage.local.get(["cfg", "logs", "lastWatchlist"]);
  const enabled = cfg.enabled !== false;
  $("status").textContent = enabled ? "CHALU" : "BAND";
  $("status").className = enabled ? "on" : "off";
  $("symbols").value = (cfg.symbols || [
    "OANDA:XAUUSD", "CRYPTO:BTCUSD", "BINANCE:SOLUSDT", "CRYPTO:XRPUSD",
    "CRYPTO:BNBUSD", "CRYPTO:ETHUSD", "OKX:METAUSDT.P", "OKX:GOOGLUSDT.P"
  ]).join("\n");
  $("idle").value = cfg.idleSeconds || 120;
  if (document.activeElement !== $("waPhone")) $("waPhone").value = cfg.waPhone || "";
  $("waOn").checked = cfg.waEnabled !== false;
  $("useWl").checked = cfg.useWatchlist !== false;
  $("muteWeak").checked = !!cfg.muteWeak;
  $("waitClose").checked = cfg.signalCandle !== false;
  $("small").checked = !!cfg.smallSignals;
  $("wlNow").textContent = lastWatchlist.length
    ? "Watchlist me abhi: " + lastWatchlist.map((s) => s.split(":").pop()).join(", ")
    : "Watchlist agle round me padhi jayegi.";
  const box = $("logs");
  box.textContent = logs.slice(-80).join("\n");
  box.scrollTop = box.scrollHeight;
}

async function saveCfg(patch) {
  const { cfg = {} } = await chrome.storage.local.get("cfg");
  await chrome.storage.local.set({ cfg: { ...cfg, ...patch } });
  load();
}

$("toggle").onclick = async () => {
  const { cfg = {} } = await chrome.storage.local.get("cfg");
  saveCfg({ enabled: cfg.enabled === false });
};
$("run").onclick = () => chrome.runtime.sendMessage({ type: "runNow" });
$("test").onclick = () => chrome.runtime.sendMessage({ type: "testTelegram" }, (r) => {
  alert(r && r.ok ? "Phone par test message bheja gaya!" : "Telegram error: " + (r && r.err));
});
$("save").onclick = () => saveCfg({
  symbols: $("symbols").value.split("\n").map((s) => s.trim()).filter(Boolean),
  idleSeconds: Math.max(30, parseInt($("idle").value, 10) || 120),
  waPhone: $("waPhone").value.replace(/\D/g, ""),
  waEnabled: $("waOn").checked,
  useWatchlist: $("useWl").checked,
  muteWeak: $("muteWeak").checked,
  signalCandle: $("waitClose").checked,
  smallSignals: $("small").checked
});
$("waTest").onclick = () => {
  alert("WhatsApp Web tab me aapki apni chat khulegi aur test message jayega. 20-40 second ruko, phir Log dekho.");
  chrome.runtime.sendMessage({ type: "testWhatsApp" });
};

$("open").onclick = () => chrome.runtime.sendMessage({ type: "openChart" });
$("rep").onclick = () => chrome.runtime.sendMessage({ type: "report" }, (r) => {
  const box = $("logs"); box.textContent = r ? r.text : "Report nahi mili"; box.scrollTop = 0;
});
chrome.tabs.query({ url: "*://*.tradingview.com/chart/*" }, (t) => {
  $("tabinfo").textContent = t.length ? "TradingView chart tab khula hai ✔" : "TradingView chart tab BAND hai - 'Chart kholo' dabao";
});
chrome.storage.onChanged.addListener((ch) => { if (ch.logs || ch.cfg || ch.lastWatchlist) load(); });
load();
