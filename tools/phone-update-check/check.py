"""Updates the phone app from inside itself on an emulator:  check.py <old.apk> <old build> <new build>"""
import json, os, re, subprocess, sys, time, urllib.request
import websocket

APK, OLD, NEW = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
PKG = "com.mrweasel.mtgscanner"
os.makedirs("shots", exist_ok=True)


def adb(*a):
    r = subprocess.run(["adb", *a], capture_output=True)
    return (r.stdout + r.stderr).decode(errors="replace").strip()


def sh(cmd): return adb("shell", cmd)
def build(): m = re.search(r"versionCode=(\d+)", sh(f"dumpsys package {PKG}")); return int(m[1]) if m else 0
def shot(n): open(f"shots/{n}.png", "wb").write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout)


def wait(what, f, secs=60):
    end = time.time() + secs
    while time.time() < end:
        try:
            v = f()
            if v: print("ok:", what, flush=True); return v
        except Exception as e: err = e; print("  ...", what, repr(e)[:150], flush=True)
        time.sleep(1.5)
    shot("failed"); print(sh("uiautomator dump /sdcard/w.xml >/dev/null; cat /sdcard/w.xml")[:6000]); print(adb("logcat", "-d", "-t", "200"))
    sys.exit("FAILED: " + what)


def js(code):
    """Runs code in the app's page (WebViews can be inspected on emulator images)."""
    pid = sh(f"pidof {PKG}").split()[0]
    adb("forward", "tcp:9333", f"localabstract:webview_devtools_remote_{pid}")
    page = next(p for p in json.load(urllib.request.urlopen("http://127.0.0.1:9333/json", timeout=10)) if p["type"] == "page")
    ws = websocket.create_connection(page["webSocketDebuggerUrl"], suppress_origin=True, timeout=20)
    try:
        ws.send(json.dumps({"id": 1, "method": "Runtime.evaluate", "params": {"expression": code, "returnByValue": True, "awaitPromise": True, "userGesture": True}}))
        while True:
            m = json.loads(ws.recv())
            if m.get("id") == 1:
                if "exceptionDetails" in m["result"]: raise RuntimeError(json.dumps(m["result"]["exceptionDetails"])[:300])
                return m["result"]["result"].get("value")
    finally: ws.close()


def tap(pattern):
    """Taps the first thing on the phone's screen whose text, name or kind matches."""
    sh("uiautomator dump /sdcard/w.xml")
    for n in re.findall(r"<node [^>]*>", sh("cat /sdcard/w.xml")):
        words = " ".join(re.findall(r' (?:text|content-desc|class)="([^"]*)"', n))
        if re.search(pattern, words):
            x1, y1, x2, y2 = map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', n).groups())
            sh(f"input tap {(x1 + x2) // 2} {(y1 + y2) // 2}"); return words
    return None


print(adb("install", APK)); assert build() == OLD, build()
sh(f"am start -n {PKG}/.AppActivity")
wait("the live site is open in the old app", lambda: js("location.hostname + ' ' + typeof updBox + ' ' + document.readyState") == "schmidt-tcg.vercel.app function complete", 180)
wait("it sees the new build", lambda: js("checkAppUpdate(true).then(() => UPD.info && UPD.info.latest)") == NEW, 90)
shot("1-offered")
pid = sh(f"pidof {PKG}")
GO = "document.querySelector('#updbox [data-u=go]').click(); 1"
wait("the banner's Update button", lambda: js(GO))
wait("Android asks to allow installs", lambda: tap("Allow from this source"))
time.sleep(2); shot("2-allowed"); sh("input keyevent BACK"); time.sleep(3)
print("app still running:", sh(f"pidof {PKG}") == pid); shot("3-back")
wait("the banner's Continue button", lambda: "Allow from this source" in js("document.querySelector('#updbox').innerText") and js(GO))
wait("Android's installer asks", lambda: tap(r"^(Update|Install) "), 180)
shot("4-installing")
wait(f"build {NEW} is installed", lambda: build() == NEW, 120)
wait("the installer's Open button", lambda: tap(r"^Open ") and sh(f"pidof {PKG}"))
wait("the updated app opens and says it's up to date", lambda: js("checkAppUpdate(true).then(() => NativeBridge.versionCode() + ' ' + UPD.info)") == f"{NEW} null", 120)
shot("5-updated"); print("UPDATED", OLD, "->", build())
