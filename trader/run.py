# -*- coding: utf-8 -*-
"""
Signal Trader launcher: brain chalata hai, gir jaye to dobara chalata hai,
aur har 5 minute GitHub se naya update dekhta hai (mila to khud update + restart).
Chrome extension ki files bhi yahi update karta hai.
"""
import os, sys, time, json, shutil, zipfile, subprocess, urllib.request, io, datetime

REPO = "ghostji8791-bit/signal-trader-agent"
BRANCH = "main"
HOME = os.path.expanduser("~")
HERE0 = os.path.dirname(os.path.abspath(__file__))
# run.py yahan hota hai: <BASE>\app\trader\run.py  -> BASE wahi se nikal lo
if os.path.basename(os.path.dirname(HERE0)).lower() == "app":
    BASE = os.path.dirname(os.path.dirname(HERE0))
else:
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

def _is_ext(d):
    m = os.path.join(d, "manifest.json")
    try:
        return os.path.exists(m) and "Signal Agent" in open(m, encoding="utf-8").read()
    except Exception:
        return False

def newer(a, b):
    """a, b se naya hai? (GitHub kabhi thodi der purana version batata hai, us par wapas nahi jana)"""
    v = lambda s: [int(x) if x.isdigit() else 0 for x in s.split(".")]
    return v(a) > v(b)

def ext_dirs():
    """Signal Agent extension kis folder se load hai - Chrome ki settings aur PC ke folders me dhoondo."""
    found = []
    # 1) Chrome ki apni settings (sabse pakka)
    ud = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Google", "Chrome", "User Data")
    if os.path.isdir(ud):
        for prof in os.listdir(ud):
            for fn in ("Secure Preferences", "Preferences"):
                p = os.path.join(ud, prof, fn)
                try:
                    js = json.load(open(p, encoding="utf-8"))
                    for ext in ((js.get("extensions") or {}).get("settings") or {}).values():
                        path = ext.get("path") or ""
                        if os.path.isabs(path) and _is_ext(path) and path not in found:
                            found.append(path)
                except Exception:
                    pass
    # 2) aam folders me (4 level tak)
    skip = {"appdata", "node_modules", ".git", "windows", "program files", "$recycle.bin"}
    roots = [HOME, os.path.dirname(BASE)]
    for root0 in roots:
        for root, dirs, files in os.walk(root0):
            depth = root[len(root0):].count(os.sep)
            dirs[:] = [x for x in dirs if x.lower() not in skip and not x.startswith(".")] if depth < 4 else []
            if "manifest.json" in files and _is_ext(root) and root not in found and os.path.abspath(root) != os.path.abspath(os.path.join(APP, "extension")):
                found.append(root)
    return found

def ext_version(d):
    try:
        return open(os.path.join(d, "version.txt")).read().strip()
    except Exception:
        return ""

def sync_extension():
    """Repo wale extension ka version alag ho to Chrome wale folder me copy karo."""
    src = os.path.join(APP, "extension")
    if not os.path.isdir(src):
        return
    want = ext_version(src)
    dirs = ext_dirs()
    if not dirs:
        log("Chrome extension ka folder nahi mila")
    for d in dirs:
        if ext_version(d) == want:
            continue
        make_secret(d)
        for root, _, files in os.walk(src):
            rel = os.path.relpath(root, src)
            os.makedirs(os.path.join(d, rel), exist_ok=True)
            for f in files:
                if f != "version.txt":
                    shutil.copy2(os.path.join(root, f), os.path.join(d, rel, f))
        shutil.copy2(os.path.join(src, "version.txt"), os.path.join(d, "version.txt"))
        log(f"Extension update {want}: {d}")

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
    sync_extension()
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

def ensure_shortcut():
    """Desktop par 'Signal Trader' icon (ek hi baar; aap hata do to dobara nahi banega)."""
    flag = os.path.join(DATA, "shortcut_v2.ok")
    if os.name != "nt" or os.path.exists(flag):
        return False
    q = lambda s: "'" + s.replace("'", "''") + "'"
    ps = ("$w=New-Object -ComObject WScript.Shell;foreach($d in @([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs'))){"
          "$s=$w.CreateShortcut((Join-Path $d 'Signal Trader.lnk'));$s.TargetPath=" + q(pythonw()) + ";$s.Arguments=" + q('"' + os.path.join(APP, "trader", "app.py") + '"')
          + ";$s.WorkingDirectory=" + q(BASE) + ";$s.IconLocation=" + q(os.path.join(APP, "trader", "icon.ico")) + ";$s.Description='Signal Trader';$s.Save()}")
    try:
        r = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps], capture_output=True, timeout=60, creationflags=0x08000000)
        if r.returncode == 0:
            open(flag, "w").write("1"); log("Desktop icon bana diya"); return True
        log("Desktop icon error: " + r.stderr.decode("utf-8", "replace")[:300])
    except Exception as e:
        log(f"Desktop icon error {e}")
    return False

def live_busy():
    """Asli trade mode chalu ho to update khud nahi lagta - app me poochta hai."""
    try:
        L = json.load(open(os.path.join(DATA, "state.json"), encoding="utf-8")).get("live") or {}
        return bool(L.get("on"))
    except Exception:
        return False

def flag(name):
    return os.path.join(DATA, name)

def single_instance():
    """Ek hi launcher chale. Port ki jagah file ka taala: port Windows kabhi rok leta hai."""
    f = open(flag("launcher.lock"), "a+")
    try:
        if os.name == "nt":
            import msvcrt; f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl; fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return f
    except OSError:
        f.close(); return None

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
    first = ensure_shortcut()
    log(f"Launcher chalu, version {local_version()}")
    try:
        sync_extension()
    except Exception as e:
        log(f"extension sync error {e}")
    brain = start_brain()
    for f in ("update_ready.txt", "update_now.txt"):
        try: os.remove(flag(f))
        except OSError: pass
    if first:      # pehli baar naya app khud khol kar dikhao
        time.sleep(4); subprocess.Popen([pythonw(), os.path.join(APP, "trader", "app.py")], cwd=BASE)
    last_check = 0
    while True:
        if brain.poll() is not None:
            log("Brain ruk gaya tha, dobara chala raha hoon")
            time.sleep(5)
            brain = start_brain()
        go = os.path.exists(flag("update_now.txt"))
        if go or time.time() - last_check > 300:
            last_check = time.time()
            try:
                rv, lv = remote_version(), local_version()
                if rv and newer(rv, lv) and live_busy() and not go:
                    open(flag("update_ready.txt"), "w").write(rv)
                elif rv and newer(rv, lv):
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
                elif go: os.remove(flag("update_now.txt"))
            except Exception as e:
                log(f"Update check nahi hua: {e}")
        time.sleep(10)

if __name__ == "__main__":
    main()
