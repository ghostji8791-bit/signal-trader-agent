// BUY/SELL box pehchanne ka code (screen ke rang aur shape se)
const BUY_COLOR = [76, 175, 80];     // hara BUY box
const SELL_COLOR = [242, 54, 69];    // lal SELL box
const UP_CANDLE = [8, 153, 129];
const DOWN_CANDLE = [242, 54, 69];
const BOX_TOL = 32;

function colorMask(img, color, tol) {
  const { data, width, height } = img;
  const m = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    if (Math.abs(data[i] - color[0]) <= tol &&
        Math.abs(data[i + 1] - color[1]) <= tol &&
        Math.abs(data[i + 2] - color[2]) <= tol) m[j] = 1;
  }
  return m;
}

function blobs(m, w, h) {
  const total = w * h;
  const seen = new Uint8Array(total);
  const q = new Int32Array(total);
  const out = [];
  for (let s = 0; s < total; s++) {
    if (!m[s] || seen[s]) continue;
    let head = 0, tail = 0, n = 0;
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    q[tail++] = s; seen[s] = 1;
    while (head < tail) {
      const p = q[head++]; n++;
      const x = p % w, y = (p / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (y + 1 < h) { const k = p + w; if (m[k] && !seen[k]) { seen[k] = 1; q[tail++] = k; } }
      if (y > 0)     { const k = p - w; if (m[k] && !seen[k]) { seen[k] = 1; q[tail++] = k; } }
      if (x + 1 < w) { const k = p + 1; if (m[k] && !seen[k]) { seen[k] = 1; q[tail++] = k; } }
      if (x > 0)     { const k = p - 1; if (m[k] && !seen[k]) { seen[k] = 1; q[tail++] = k; } }
    }
    out.push([x0, y0, x1, y1, n]);
  }
  return out;
}

function findLabelBoxes(img, color) {
  const out = [];
  for (const [x0, y0, x1, y1, n] of blobs(colorMask(img, color, BOX_TOL), img.width, img.height)) {
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w >= 22 && w <= 110 && h >= 12 && h <= 60 && n / (w * h) >= 0.45 && w >= h) out.push([x0, y0, x1, y1]);
  }
  return out;
}

function lastCandleX(img) {
  const { width: w, height: h } = img;
  const a = colorMask(img, UP_CANDLE, 30), b = colorMask(img, DOWN_CANDLE, 30);
  let last = -1;
  for (let x = 0; x < w - 15; x++) {           // right kinare ke price-label chhodo
    let c = 0;
    for (let y = 0; y < h; y++) { const k = y * w + x; if (a[k] || b[k]) c++; }
    if (c >= 4) last = x;
  }
  return last;
}

// Return: ['BUY'] / ['SELL'] / [] - sirf aakhri candle ke paas wale box
function detectSignals(img, nearPx) {
  const lx = lastCandleX(img);
  if (lx < 0) return [];
  const found = [];
  for (const [side, col] of [["BUY", BUY_COLOR], ["SELL", SELL_COLOR]]) {
    for (const [x0, , x1] of findLabelBoxes(img, col)) {
      if ((x0 + x1) / 2 >= lx - nearPx) { found.push(side); break; }
    }
  }
  return found;
}

if (typeof module !== "undefined") module.exports = { detectSignals, findLabelBoxes, lastCandleX, BUY_COLOR, SELL_COLOR };

// ---- Trend: neeli (9 EMA) narangi (21 EMA) ke upar hai ya neeche ----
function emaTrend(img, lx) {
  const { data, width: w, height: h } = img;
  let bSum = 0, bN = 0, oSum = 0, oN = 0;
  for (let x = Math.max(0, lx - 12); x <= Math.min(w - 16, lx); x++) {
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
      if (b > 150 && b - r > 60 && b - g > 40) { bSum += y; bN++; }
      else if (r > 200 && g > 90 && g < 190 && b < 110 && r - b > 120) { oSum += y; oN++; }
    }
  }
  if (!bN || !oN) return "pata nahi";
  // screen par upar = chhota y
  return (bSum / bN) < (oSum / oN) ? "UP" : "DOWN";
}
if (typeof module !== "undefined") module.exports.emaTrend = emaTrend;
