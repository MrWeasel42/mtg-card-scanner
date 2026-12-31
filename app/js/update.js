/* Phone app: live updates and the in-app APK updater.
   The screens load live from schmidt-tcg.vercel.app, so web changes arrive by themselves. The Android shell itself
   (camera, notifications…) only changes when a new APK is built: then a big box offers it on
   any page: "Update" downloads the APK from the GitHub release and opens Android's installer.
   The app can stay open for days, so it also looks each time you come back to it.  node --test tools/app-check/update.test.js */
const UPD = { info: (() => { try { return JSON.parse(localStorage.getItem("updInfo") || "null"); } catch { return null; } })(), state: "", at: 0, wait: 0 };
const APK_URL = "https://github.com/MrWeasel42/mtg-card-scanner/releases/download/phone-app/SchmidtTCG.apk";
async function checkAppUpdate(force = false) {
  if (!PHONE || !NativeBridge.versionCode) return;
  const mine = +NativeBridge.versionCode() || 0;
  if (UPD.info && UPD.info.latest <= mine) UPD.info = null;
  if (!force && Date.now() - (+localStorage.getItem("updChecked") || 0) < 30 * 60e3) return offerUpdate();
  if (force) toast("Checking for an app update…");
  try {
    const r = await fetch("https://api.github.com/repos/MrWeasel42/mtg-card-scanner/releases/tags/phone-app", { cache: "no-store" });
    if (!r.ok) throw new Error(r.status === 403 ? "GitHub is limiting checks right now, try again in a bit" : "GitHub said " + r.status);
    const j = await r.json();
    const m = /versionCode:\s*(\d+)/.exec(j.body || "") || /build 1\.0\.(\d+)/.exec(j.body || "");
    const latest = m ? +m[1] : 0;
    UPD.info = latest > mine ? { latest, mine } : null;
    localStorage.setItem("updChecked", String(Date.now())); localStorage.setItem("updInfo", JSON.stringify(UPD.info));
    if (route.v === "home" || route.v === "settings") redraw();
    if (!UPD.info) { if (force) toast(`The app is up to date (build ${mine}).`); }
    else if (force) updBox(); else offerUpdate();
  } catch (e) { if (force) toast("Couldn't check for updates: " + (e.message || "no connection")); }
}
/** A new build is offered once, in a big box over whatever page is open: Update, or Not now, which says where to find it later.
    It stays until one of them is tapped, whatever page is drawn behind it (drawShell). It waits while another box, the viewer or a game's life counter is open, or you're typing. */
function offerUpdate() {
  if (!UPD.info || UPD.state || lsGet("updSkip", "") === String(UPD.info.latest) || $("#updbox") || document.hidden || route.v === "login") return;
  if ($("#sheet") || $("#viewer") || $(".peek") || $(".life") || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || "")) { clearTimeout(UPD.wait); UPD.wait = setTimeout(offerUpdate, 5000); return; }
  updBox();
}
/** What the box says at each step. */
function updBox(step = "offer", note = "") {
  const steps = {
    offer: ["Update available", `A new version of Schmidt TCG is ready: build ${UPD.info?.latest} (you have ${UPD.info?.mine}). It installs over this one, and your cards and settings stay put.`, "Not now", "later", "Update", "go"],
    busy: ["Updating…", UPD.state, "Hide", "hide"],
    later: ["OK, not now", "When you're ready, go to Settings (the gear on the Home page) > App updates and tap Update.", "Show me", "show", "Got it", "hide"],
    allow: ["One switch to turn on", "Android wants your OK first. Turn on \"Allow from this source\" for Schmidt TCG, come back here and tap Continue.", "Not now", "later", "Continue", "go"],
    install: ["Almost there", "Tap Update on Android's screen to finish. If you closed it, tap Try again.", "Not now", "later", "Try again", "go"],
    error: ["The update didn't download", note, "Not now", "later", "Try again", "go"],
  }[step];
  let d = $("#updbox"); if (!d) { d = document.createElement("div"); d.id = "updbox"; d.addEventListener("click", updTap); document.body.appendChild(d); }
  const [title, text, l1, a1, l2, a2] = steps;
  d.innerHTML = `<div class="ub"><div class="ico-c">${icon("download")}</div><h2>${esc(title)}</h2><p id="updsay">${esc(text)}</p>${step === "busy" ? `<div class="ubar"><i id="updbar"></i></div>` : ""}
    <div class="ubtns"><button class="btn outline" data-u="${a1}">${l1}</button>${l2 ? `<button class="btn primary" data-u="${a2}">${l2}</button>` : ""}</div></div>`;
}
function updClose() { $("#updbox")?.remove(); }
function updTap(e) {
  const a = e.target.closest("[data-u]")?.dataset.u;
  if (a === "go") installAppUpdate();
  else if (a === "hide") updClose();
  else if (a === "show") { updClose(); go("settings"); $("#appupd")?.scrollIntoView({ block: "center" }); }
  else if (a === "later") updLater();
}
/** Not now: this build isn't offered again by itself. It stays in Settings, and the next build gets its own box. */
function updLater() {
  if (UPD.info) try { localStorage.setItem("updSkip", String(UPD.info.latest)); } catch { /* full */ }
  updBox("later"); if (route.v === "home") redraw();
}
/** The phone's back button. It can't put the offer away: that one stays until Update or Not now is tapped (Eric's pick). */
function updBack() { if (!$("#updbox [data-u=later]")) updClose(); }
if (PHONE) document.addEventListener("visibilitychange", () => { if (!document.hidden) checkAppUpdate(); });
/** The card on Home (until you say Not now) and in Settings (always). */
function updateCard(home = false) {
  if (!PHONE || !UPD.info || (home && lsGet("updSkip", "") === String(UPD.info.latest))) return "";
  return `<div class="card-s" style="border:1px solid var(--teal)"><div class="row"><div class="grow"><div class="t" style="margin:0">App update available</div>
    <div class="muted small">Build ${UPD.info.latest} (you have ${UPD.info.mine}) · new phone features</div></div>
    <button class="btn primary" onclick="installAppUpdate()">${UPD.state ? `<span class="spinner" style="width:14px;height:14px;border-width:2px"></span>` : icon("download")} Update</button></div>
    ${UPD.state ? `<div class="muted small" id="updst" style="margin-top:8px">${esc(UPD.state)}</div>` : ""}</div>`;
}
function installAppUpdate() {
  if (!UPD.state || Date.now() - UPD.at > 60e3) {      // a second tap would write over the download that's running
    UPD.state = "Downloading…"; UPD.at = Date.now(); NativeBridge.installUpdate(APK_URL);
  }
  updBox("busy"); if (route.v === "home" || route.v === "settings") redraw();
}
function onUpdateEvent(d) {
  UPD.at = Date.now();
  if (d.state === "downloading") {
    const part = d.total > 0 ? Math.round(d.got / d.total * 100) + "%" : "";
    UPD.state = "Downloading… " + (part || (d.got / 1048576).toFixed(1) + " MB");
    for (const id of ["#updst", "#updsay"]) if ($(id) && (id === "#updst" || $("#updbar"))) $(id).textContent = UPD.state;
    if ($("#updbar")) $("#updbar").style.width = part || "0"; return;
  }
  UPD.state = "";
  updBox(d.state === "permission" ? "allow" : d.state === "installing" ? "install" : "error", d.error || "Check your connection and try again.");
  if (route.v === "home" || route.v === "settings") redraw();
}
