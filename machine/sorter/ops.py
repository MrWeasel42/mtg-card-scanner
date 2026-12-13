"""Looking after the machine while nobody is standing at it: notifications (email, ntfy phone push) and the
Systems check page.

Settings used (all in Settings on the touchscreen / web page):
    notifyKinds   which events send a message: stop (jam, emergency stop, error), valuable, watch, lot, done
    notifyEmail   where to send the email, with smtpHost / smtpPort / smtpUser / smtpPassword / smtpStartTls
    notifyNtfy    an ntfy.sh topic (install the free ntfy app on a phone and subscribe to it for a push message)
"""
from __future__ import annotations

import json
import shutil
import smtplib
import threading
import time
import urllib.request
from email.message import EmailMessage

NOTIFY_KINDS = ["stop", "valuable", "watch", "lot", "done"]


def send_email(s: dict, subject: str, body: str) -> str | None:
    """None when sent, else why not."""
    to, host = (s.get("notifyEmail") or "").strip(), (s.get("smtpHost") or "").strip()
    if not to or not host:
        return "Email isn't set up (needs an address and an SMTP server)."
    msg = EmailMessage()
    msg["Subject"], msg["To"] = subject, to
    msg["From"] = s.get("smtpUser") or to
    msg.set_content(body)
    try:
        port = int(s.get("smtpPort") or 587)
        with smtplib.SMTP(host, port, timeout=15) as smtp:
            if s.get("smtpStartTls", True):
                smtp.starttls()
            if s.get("smtpUser"):
                smtp.login(s["smtpUser"], s.get("smtpPassword") or "")
            smtp.send_message(msg)
    except Exception as e:                                   # noqa: BLE001
        return f"Email failed: {e}"
    return None


def send_ntfy(s: dict, title: str, body: str) -> str | None:
    topic = (s.get("notifyNtfy") or "").strip().strip("/")
    if not topic:
        return "No ntfy topic set."
    try:
        req = urllib.request.Request(f"https://ntfy.sh/{topic}", data=body.encode(), method="POST",
                                     headers={"Title": title.encode("ascii", "ignore").decode() or "Card sorter"})
        urllib.request.urlopen(req, timeout=10).read()
    except Exception as e:                                   # noqa: BLE001
        return f"Phone message failed: {e}"
    return None


def notify(s: dict, kind: str, title: str, body: str, log=lambda text: None, wait: bool = False) -> list[str]:
    """Sends a message by every channel that is set up, if this kind of event is turned on. In the background
    unless wait. Returns the problems (only when wait)."""
    if kind not in (s.get("notifyKinds") or []):
        return []
    problems: list[str] = []

    def work():
        for fn in (send_email, send_ntfy):
            has = (s.get("notifyEmail") and s.get("smtpHost")) if fn is send_email else s.get("notifyNtfy")
            if not has:
                continue
            err = fn(s, title, body)
            if err:
                problems.append(err)
                log(err)
    if wait:
        work()
    else:
        threading.Thread(target=work, daemon=True).start()
    return problems


# ------------------------------------------------------------------------------------------------ systems check
def _row(name: str, status: str, detail: str, fix: str = "") -> dict:
    return {"name": name, "status": status, "detail": detail, "fix": fix}      # status: ok | warn | fail | skip


def ping_i2c(addr: int) -> bool:
    from smbus2 import SMBus
    with SMBus(1) as b:
        b.read_byte(addr)
    return True


def systems_check(m) -> list[dict]:
    """Looks at everything the machine needs and says what's wrong and what to do. Hardware is only touched while
    nothing is sorting (the doors and sensors are busy then)."""
    rows: list[dict] = []
    busy = m.state in ("running", "starting", "stopping")
    cfg = m.cfg

    rows.append(_row("Software", "ok", m.version()))
    try:
        du = shutil.disk_usage(m.data_dir)
        gb = du.free / 1e9
        rows.append(_row("Storage", "ok" if gb >= 2 else ("warn" if gb >= 0.5 else "fail"), f"{gb:.1f} GB free",
                         "Delete old sessions (Sessions list) to make room." if gb < 2 else ""))
    except OSError as e:
        rows.append(_row("Storage", "fail", str(e)))
    try:
        with open("/sys/class/thermal/thermal_zone0/temp") as f:
            t = int(f.read()) / 1000
        rows.append(_row("Pi temperature", "ok" if t < 70 else ("warn" if t < 80 else "fail"), f"{t:.0f} °C ({t * 9 / 5 + 32:.0f} °F)",
                         "Check the fan and the case vents." if t >= 70 else ""))
    except OSError:
        rows.append(_row("Pi temperature", "skip", "not available here"))

    st = m.local.status()
    rows.append(_row("Card reader on this machine", "ok" if m.local.ready else ("warn" if st["state"] in ("starting", "loading") else "fail"),
                     st.get("detail") or st["state"], "" if m.local.ready else "Settings → Check for updates, or wait while the catalog loads."))
    rows.append(_row("PC app", "ok" if m.pc.online else "skip",
                     f"connected: {getattr(m.pc, 'name', '')}" if m.pc.online else "not connected (optional: the machine identifies cards itself)"))

    if m.sim:
        for n in ("Motor board", "Door servos", "Break-beams", "Bin-level sensors", "Camera", "Lights"):
            rows.append(_row(n, "ok", "simulated"))
        return rows
    if busy:
        rows.append(_row("Hardware", "skip", "A session is running: stop it to test the hardware."))
        return rows

    ks = m._klipper_state()
    rows.append(_row("Motor board", "ok" if ks == "ready" else "fail", ks,
                     "" if ks == "ready" else "Check the USB cable and the 24 V supply; it restarts by itself every 20 s."))
    for name, addr in (("Door servo board", 0x40), ("Break-beam board", int(cfg["hub"].get("mcp23017", 0x27)))):
        try:
            ping_i2c(addr)
            rows.append(_row(name, "ok", f"answers at 0x{addr:02x}"))
        except Exception as e:                                # noqa: BLE001
            rows.append(_row(name, "fail", f"no answer at 0x{addr:02x} ({e})", "Check the hub cable and the 5 V on the hub."))
    try:
        import hw
        lv = hw.Levels(cfg).distances()
        bad = [i + 1 for i, v in enumerate(lv) if v <= 0]
        rows.append(_row("Bin-level sensors", "warn" if bad else "ok",
                         ", ".join(f"bin {i + 1}: {v} mm ({v / 25.4:.1f} in)" for i, v in enumerate(lv)),
                         f"No reading from bin {', '.join(map(str, bad))}: check that sensor's cable." if bad else ""))
    except Exception as e:                                    # noqa: BLE001
        rows.append(_row("Bin-level sensors", "fail", str(e), "Check the hub's level-sensor switches (0x71 / 0x72)."))
    try:
        with m._cam_lock:
            j = m.camera().jpeg()
        rows.append(_row("Camera", "ok" if len(j) > 5000 else "warn", f"photo taken ({len(j) // 1024} KB)"))
    except Exception as e:                                    # noqa: BLE001
        rows.append(_row("Camera", "fail", str(e), "Reseat the camera ribbon cable and reboot."))
    try:
        m.lights(True)
        time.sleep(0.3)
        m.lights(False)
        rows.append(_row("Lights", "ok", "switched on and off"))
    except Exception as e:                                    # noqa: BLE001
        rows.append(_row("Lights", "fail", str(e)))
    return rows
