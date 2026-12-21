# -*- coding: utf-8 -*-
"""
Signal Trader launcher: brain chalata hai, gir jaye to dobara chalata hai,
aur har 5 minute GitHub se naya update dekhta hai (mila to khud update + restart).
Chrome extension ki files bhi yahi update karta hai.
"""
import os, sys, time, json, socket, shutil, zipfile, subprocess, urllib.request, io, datetime

REPO = "ghostji8791-bit/signal-trader-agent"
BRANCH = "main"
HOME = os.path.expanduser("~")
BASE = os.environ.get("ST_BASE") or os.path.join(HOME, "Documents", "SignalTrader")
APP = os.path.join(BASE, "app")
DATA = os.path.join(BASE, "data")
os.makedirs(DATA, exist_ok=True)
LOG = os.path.join(DATA, "launcher.log")
HERE = os.path.dirname(os.path.abspath(__file__))

def log(m):
    try:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(f"[{datetime.datetime.now():%d/%m %H:%M:%S}] {m}\n")
    except Exception:
        pass

def local_version():
    try:
        return open(os.path.join(APP, "version.txt")).read().strip()
    except Exception:
        return "0"

def remote_version():
    url = f"https://raw.githubusercontent.com/{REPO}/{BRANCH}/version.txt?t={int(time.time())}"
    return urllib.request.urlopen(url, timeout=20).read().decode().strip()

def ext_dirs():
    out = []
    for docs in (os.path.join(HOME, "Documents"), os.path.join(HOME, "OneDrive", "Documents")):
        d = os.path.join(docs, "SignalAgent")
        m = os.path.join(d, "manifest.json")
        if os.path.exists(m):
            try:
                if "Signal Agent" in open(m, encoding="utf-8").read():
                    out.append(d)
            except Exception:
                pass
    return out

def make_secret(d):
    """Purane extension code se Telegram token nikal kar secret.json me rakho (ye file GitHub par nahi hai)."""
    import re
    sp = os.path.join(d, "secret.json")
    if os.path.exists(sp):
        return
    try:
        src = open(os.path.join(d, "background.js"), encoding="utf-8").read()
        t = re.search(r'token:\s*"(\d+:[A-Za-z0-9_-]+)"', src)
        c = re.search(r'chatId:\s*"(-?\d+)"', src)
        if t and c:
            json.dump({"token": t.group(1), "chatId": c.group(1)}, open(sp, "w"))
            log("secret.json bana diya")
    except Exception as e:
        log(f"secret error {e}")

def copy_tree(src, dst):
    for root, dirs, files in os.walk(src):
        rel = os.path.relpath(root, src)
        os.makedirs(os.path.join(dst, rel), exist_ok=True)
        for f in files:
            shutil.copy2(os.path.join(root, f), os.path.join(dst, rel, f))

def install_from_github():
    url = f"https://codeload.github.com/{REPO}/zip/refs/heads/{BRANCH}"
    raw = urllib.request.urlopen(url, timeout=60).read()
    tmp = os.path.join(BASE, "_update")
    shutil.rmtree(tmp, ignore_errors=True)
    zipfile.ZipFile(io.BytesIO(raw)).extractall(tmp)
    top = os.path.join(tmp, os.listdir(tmp)[0])
    copy_tree(top, APP)
    # extension files (version.txt badalte hi extension khud reload ho jata hai; version.txt sabse aakhir me)
    src_ext = os.path.join(top, "extension")
    if os.path.isdir(src_ext):
        for d in ext_dirs():
            make_secret(d)
            for root, _, files in os.walk(src_ext):
                rel = os.path.relpath(root, src_ext)
                os.makedirs(os.path.join(d, rel), exist_ok=True)
                for f in files:
                    if f != "version.txt":
                        shutil.copy2(os.path.join(root, f), os.path.join(d, rel, f))
            shutil.copy2(os.path.join(src_ext, "version.txt"), os.path.join(d, "version.txt"))
            log(f"Extension update: {d}")
    shutil.rmtree(tmp, ignore_errors=True)

def pythonw():
    exe = sys.executable
    w = os.path.join(os.path.dirname(exe), "pythonw.exe")
    return w if os.path.exists(w) else exe

def ensure_startup():
    if os.name != "nt":
        return
    st = os.path.join(os.environ.get("APPDATA", ""), "Microsoft", "Windows", "Start Menu", "Programs", "Startup")
    if not os.path.isdir(st):
        return
    vbs = os.path.join(st, "SignalTrader.vbs")
    run = os.path.join(APP, "trader", "run.py")
    body = f'CreateObject("WScript.Shell").Run """{pythonw()}"" ""{run}""", 0, False\r\n'
    try:
        if not os.path.exists(vbs) or open(vbs).read() != body:
            open(vbs, "w").write(body)
            log("Windows start par auto-chalu set kiya")
    except Exception as e:
        log(f"startup error {e}")

def single_instance():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(("127.0.0.1", 8766))
        s.listen(1)
        return s
    except OSError:
        return None

def start_brain():
    flags = 0x08000000 if os.name == "nt" else 0   # CREATE_NO_WINDOW
    env = dict(os.environ, ST_BASE=BASE, PYTHONIOENCODING="utf-8")
    return subprocess.Popen([sys.executable, os.path.join(APP, "trader", "brain.py")], cwd=BASE, env=env,
                            creationflags=flags, stdout=subprocess.DEVNULL, stderr=open(os.path.join(DATA, "brain.err"), "a"))

def main():
    lock = single_instance()
    if not lock:
        return   # pehle se chal raha hai
    ensure_startup()
    log(f"Launcher chalu, version {local_version()}")
    brain = start_brain()
    last_check = 0
    while True:
        if brain.poll() is not None:
            log("Brain ruk gaya tha, dobara chala raha hoon")
            time.sleep(5)
            brain = start_brain()
        if time.time() - last_check > 300:
            last_check = time.time()
            try:
                rv, lv = remote_version(), local_version()
                if rv and rv != lv:
                    log(f"Naya update mila {lv} -> {rv}")
                    install_from_github()
                    brain.terminate()
                    try: brain.wait(10)
                    except Exception: brain.kill()
                    lock.close()
                    flags = 0x08000000 if os.name == "nt" else 0
                    subprocess.Popen([pythonw(), os.path.join(APP, "trader", "run.py")], cwd=BASE, creationflags=flags)
                    log("Update ho gaya, naya launcher chala diya")
                    return
            except Exception as e:
                log(f"Update check nahi hua: {e}")
        time.sleep(10)

if __name__ == "__main__":
    main()
