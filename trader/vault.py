# -*- coding: utf-8 -*-
"""API key ki tijori. Windows par DPAPI se lock hoti hai: sirf isi PC ke isi Windows user se khulegi.
Ye file kabhi GitHub / Telegram / log me nahi jati."""
import os, json, base64

def _dpapi(data, protect):
    import ctypes
    from ctypes import wintypes
    class BLOB(ctypes.Structure):
        _fields_ = [("cb", wintypes.DWORD), ("pb", ctypes.POINTER(ctypes.c_char))]
    buf = ctypes.create_string_buffer(data, len(data))
    src, dst = BLOB(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))), BLOB()
    fn = ctypes.windll.crypt32.CryptProtectData if protect else ctypes.windll.crypt32.CryptUnprotectData
    if not fn(ctypes.byref(src), None, None, None, None, 0x1, ctypes.byref(dst)):
        raise OSError("Windows tijori (DPAPI) ne mana kar diya")
    out = ctypes.string_at(dst.pb, dst.cb)
    ctypes.windll.kernel32.LocalFree(dst.pb)
    return out

def save(path, obj):
    raw = json.dumps(obj).encode()
    blob = {"kind": "dpapi", "data": base64.b64encode(_dpapi(raw, True)).decode()} if os.name == "nt" \
        else {"kind": "plain", "data": base64.b64encode(raw).decode()}
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(blob, f)

def load(path):
    try:
        with open(path) as f:
            b = json.load(f)
        raw = base64.b64decode(b["data"])
        return json.loads(_dpapi(raw, False) if b["kind"] == "dpapi" else raw)
    except Exception:
        return None

def forget(path):
    try:
        os.remove(path)
    except OSError:
        pass
