"""Opens a phone app build on an emulator and uses what the web pages and the camera screen need:  check.py <apk>"""
import json, re, subprocess, sys, time, urllib.request, os
import websocket
APK, PKG = sys.argv[1], "com.mrweasel.mtgscanner"
os.makedirs("shots", exist_ok=True)
def adb(*a): r = subprocess.run(["adb", *a], capture_output=True); return (r.stdout + r.stderr).decode(errors="replace").strip()
def sh(c): return adb("shell", c)
def shot(n): open(f"shots/{n}.png", "wb").write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout)
def js(code):
    adb("forward", "tcp:9333", "localabstract:webview_devtools_remote_" + sh(f"pidof {PKG}").split()[0])
    page = next(p for p in json.load(urllib.request.urlopen("http://127.0.0.1:9333/json", timeout=10)) if p["type"] == "page")
    ws = websocket.create_connection(page["webSocketDebuggerUrl"], suppress_origin=True, timeout=20)
    try:
        ws.send(json.dumps({"id": 1, "method": "Runtime.evaluate", "params": {"expression": code, "returnByValue": True, "awaitPromise": True, "userGesture": True}}))
        while (m := json.loads(ws.recv())).get("id") != 1: pass
        return m["result"]["result"].get("value", m["result"])
    finally: ws.close()
def bad(why): shot("failed"); print(adb("logcat", "-d", "-t", "400")); sys.exit("FAILED: " + why)
def wait(what, f, secs=90):
    end = time.time() + secs; got = None
    while time.time() < end:
        try:
            got = f()
            if got: print("ok:", what, "->", str(got)[:200], flush=True); return got
        except Exception as e: got = repr(e)
        time.sleep(2)
    bad(f"{what} ({got})")
print(adb("install", "-g", APK)); adb("logcat", "-c"); sh(f"am start -n {PKG}/.AppActivity")
wait("site open in the app", lambda: js("document.readyState === 'complete' && location.hostname === 'schmidt-tcg.vercel.app' && typeof Store === 'object' && NativeBridge.versionCode()"), 180)
print("ai:", js("NativeBridge.aiStatus()"), "| rules:", js("NativeBridge.rulesStatus()")); shot("1-open")
js("NativeBridge.setWifiOnly(false); NativeBridge.catalogDownload()")
wait("card database downloaded", lambda: js("NativeBridge.catalogReady()") == "true", 240)
wait("card search in it", lambda: js("NativeBridge.sql(\"SELECT name, set_code FROM cards WHERE name = 'Sol Ring' LIMIT 1\", '[]')"))
pid = sh(f"pidof {PKG}"); js("NativeBridge.scanStart('{}')")
wait("camera screen on top", lambda: "ScanActivity" in sh("dumpsys activity activities | grep -m1 topResumedActivity"))
time.sleep(25); shot("2-scan")
if "ScanActivity" not in sh("dumpsys activity activities | grep -m1 topResumedActivity") or sh(f"pidof {PKG}") != pid: bad("the camera screen closed")
log = adb("logcat", "-d"); err = [l for l in log.splitlines() if re.search(r"FATAL EXCEPTION|NoClassDefFound|ClassNotFound|NoSuchMethod|MlKitException|UnsatisfiedLink", l)]
print("camera and text reader lines:", [l[31:170] for l in log.splitlines() if re.search(r"mlkit|TextRecogni|PipelineManager|native.*ocr", l, re.I)][:8]); print("errors:", err[:20])
if any("FATAL" in l for l in err): bad("a crash")
print("PASSED")
