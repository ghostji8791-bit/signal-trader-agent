# Signal Trader Agent

- `extension/` - Chrome extension (aankh): TradingView se signal, candles, bias padhta hai.
- `trader/` - Python day-trader brain: trade lena hai ya nahi, paper trading, seekhna, subah plan, shaam report.
- `trader/ui/` - desktop app (cockpit, future candles, soch, seekh). Desktop par 'Signal Trader' icon se khulta hai.
- `trader/live.py`, `trader/shark.py` - Shark Exchange par asli trade, sirf har-trade ijaazat se. API key PC par Windows ke taale me rehti hai.
- `trader/indicator.py` - 9/21 EMA ke signal (X, BUY/SELL box, triangle) app ke andar, band candle par.
- `tests/` - nakli Shark server par test.
- `install.ps1` - ek baar ka setup (Windows).

Telegram token GitHub par nahi hai - wo PC par `secret.json` me rehta hai.
Paper trading = nakli paise. Ye financial advice nahi hai.
