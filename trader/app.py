# -*- coding: utf-8 -*-
"""Desktop icon isi ko chalata hai: agent chalu na ho to chalu karo, phir app ki apni window kholo."""
import os, sys, time, json, subprocess, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(os.path.dirname(HERE)) if os.path.basename(os.path.dirname(HERE)).lower() == "app" else os.environ.get("ST_BASE") or os.path.join(os.path.expanduser("~"), "Documents", "SignalTrader")
OPEN = urllib.request.build_opener(urllib.request.ProxyHandler({}))          # PC par proxy / VPN ho to bhi seedha

def alive():
    """Agent jis port par hai uska pata (brain.py port.txt me likhta hai), warna None. Doosre program ko agent nahi maanta."""
    try:
        u = "http://127.0.0.1:" + str(int(open(os.path.join(BASE, "data", "port.txt")).read()))
        return u if json.loads(OPEN.open(u + "/ping", timeout=2).read()).get("app") == "signal-trader" else None
    except Exception: return None

def browser():
    pf = [os.environ.get(k, "") for k in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")]
    for rel in (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe"):
        for p in pf:
            f = os.path.join(p, rel)
            if p and os.path.exists(f): return f

def problem():
    """Agent chalu nahi hua: khaali window ke bajay wajah dikhao."""
    txt = []
    for f in ("launcher.log", "brain.err"):
        try: txt += open(os.path.join(BASE, "data", f), encoding="utf-8", errors="replace").read().strip().splitlines()[-6:]
        except OSError: pass
    m = "Agent chalu nahi ho paya. Is window ki photo Claude chat me bhejo.\n\n" + "\n".join(x[:160] for x in txt)
    if os.name == "nt":
        import ctypes; ctypes.windll.user32.MessageBoxW(0, m, "Signal Trader", 0x30)
    else: print(m)

def main():
    url = alive()
    if not url:
        subprocess.Popen([sys.executable, os.path.join(HERE, "run.py")], cwd=BASE)
        t = time.time()
        while time.time() - t < 45 and not url: time.sleep(.5); url = alive()
        if not url: return problem()
    b = browser()
    if b:      # alag profile: aapke Chrome/Edge tab, history aur extension se bilkul alag window
        subprocess.Popen([b, f"--app={url}/app", "--user-data-dir=" + os.path.join(BASE, "data", "window"), "--window-size=1440,900", "--no-first-run", "--no-default-browser-check", "--disable-extensions"])
    else:
        import webbrowser; webbrowser.open(url + "/app")

if __name__ == "__main__":
    main()
