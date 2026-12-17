/* Phone app: live updates and the in-app APK updater.
   The screens load live from schmidt-tcg.vercel.app, so web changes arrive by themselves. The Android shell itself
   (camera, notifications…) only changes when a new APK is built: then the home screen offers "Update", which
   downloads the APK from the GitHub release and opens Android's installer. */
const UPD = { info: (() => { try { return JSON.parse(localStorage.getItem("updInfo") || "null"); } catch { return null; } })(), state: "" };
const APK_URL = "https://github.com/MrWeasel42/mtg-card-scanner/releases/download/phone-app/SchmidtTCG.apk";
async function checkAppUpdate(force = false) {
  if (!PHONE || !NativeBridge.versionCode) return;
  const mine = +NativeBridge.versionCode() || 0;
  if (UPD.info && UPD.info.latest <= mine) UPD.info = null;
  if (!force && Date.now() - (+localStorage.getItem("updChecked") || 0) < 3 * 3600e3) return;
  try {
    const j = await (await fetch("https://api.github.com/repos/MrWeasel42/mtg-card-scanner/releases/tags/phone-app")).json();
    const m = /versionCode:\s*(\d+)/.exec(j.body || "") || /build 1\.0\.(\d+)/.exec(j.body || "");
    const latest = m ? +m[1] : 0;
    UPD.info = latest > mine ? { latest, mine } : null;
    localStorage.setItem("updChecked", String(Date.now())); localStorage.setItem("updInfo", JSON.stringify(UPD.info));
    if (route.v === "home" || route.v === "settings") redraw();
    if (force && !UPD.info) toast("The app is up to date.");
  } catch { if (force) toast("Couldn't check for updates."); }
}
function updateCard() {
  if (!PHONE || !UPD.info) return "";
  return `<div class="card-s" style="border:1px solid var(--teal)"><div class="row"><div class="grow"><div class="t" style="margin:0">App update available</div>
    <div class="muted small">Build ${UPD.info.latest} (you have ${UPD.info.mine}) · new phone features</div></div>
    <button class="btn primary" onclick="installAppUpdate()">${UPD.state ? `<span class="spinner" style="width:14px;height:14px;border-width:2px"></span>` : icon("download")} Update</button></div>
    ${UPD.state ? `<div class="muted small" id="updst" style="margin-top:8px">${esc(UPD.state)}</div>` : ""}</div>`;
}
function installAppUpdate() { UPD.state = "Downloading…"; redraw(); NativeBridge.installUpdate(APK_URL); }
function onUpdateEvent(d) {
  if (d.state === "downloading") UPD.state = d.total > 0 ? `Downloading… ${Math.round(d.got / d.total * 100)}%` : `Downloading… ${(d.got / 1048576).toFixed(1)} MB`;
  else if (d.state === "installing") { UPD.state = ""; toast("Tap Install on Android's screen.", 5000); }
  else if (d.state === "permission") { UPD.state = ""; toast("Allow \"Install unknown apps\" for Schmidt TCG, then come back and tap Update again.", 7000); }
  else if (d.state === "error") { UPD.state = ""; toast("Update download failed: " + (d.error || ""), 6000); }
  const s = $("#updst"); if (s && UPD.state) s.textContent = UPD.state; else if (route.v === "home") redraw();
}
