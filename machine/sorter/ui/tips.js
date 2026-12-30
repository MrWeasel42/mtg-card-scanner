/* Hover labels: rest the mouse on a button and a small label says what it does (or what it's set to), without clicking.
   The text is the button's title="…" (or aria-label). Drawn here instead of by the browser because the browser's own
   labels take a second, look out of place, and can fail to show for pages inside the Windows app. A finger never
   triggers it. app/js/tips.js and machine/sorter/ui/tips.js are the same file: change them together. */
"use strict";
(function hoverTips() {
  const WAIT = 300, WARM = 500;                 // ms before the first label; moving along a row, the next one is instant
  let on = null, box = null, timer = 0, hidAt = 0, quiet = null, mx = -1, my = -1;
  /** The label for whatever is under the mouse: the nearest element with one. Its title moves to data-tip so the
      browser doesn't draw a second label; aria-label keeps it readable by screen readers. */
  function find(t) {
    const el = t?.closest?.("[title],[data-tip],[aria-label]"); if (!el || el.ownerSVGElement) return null;
    const title = el.getAttribute("title");
    if (title != null) { el.removeAttribute("title"); el.dataset.tip = title; if (title && !el.hasAttribute("aria-label") && !el.textContent.trim()) el.setAttribute("aria-label", title); }
    return text(el) ? el : null;
  }
  const text = el => (el.dataset.tip || el.getAttribute("aria-label") || "").trim();
  function hide() { clearTimeout(timer); if (box && !box.hidden) { box.hidden = true; hidAt = Date.now(); } on = null; }
  function show(el) {
    if (!el.isConnected) return hide();
    if (!box) { box = document.createElement("div"); box.id = "tip"; box.setAttribute("aria-hidden", "true"); }
    if (!box.isConnected) document.documentElement.appendChild(box);   // outside <body>, which the web app redraws whole
    box.textContent = text(el); box.hidden = false;
    const r = el.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, W = document.documentElement.clientWidth, gap = 8;
    const below = r.bottom + gap + h <= innerHeight - 4;
    box.style.left = Math.max(6, Math.min(W - w - 6, r.left + r.width / 2 - w / 2)) + "px";
    box.style.top = Math.max(4, below ? r.bottom + gap : r.top - gap - h) + "px";
  }
  function over(el, now = false) {
    if (el === on) return;
    hide(); if (!el) return;
    on = el;
    if (now || Date.now() - hidAt < WARM) show(el); else timer = setTimeout(() => on && show(on), WAIT);
  }
  /** The page redrew (the sorter's screens do it every second): carry on with the same button's new copy, if it's there. */
  function redrawn() {
    const el = find(document.elementFromPoint(mx, my));
    if (!el || text(el) !== text(on)) return hide();
    on = el; if (box && !box.hidden) show(el);
  }
  document.addEventListener("pointerover", e => { if (e.pointerType !== "mouse") return; mx = e.clientX; my = e.clientY; if (!quiet) over(find(e.target)); });
  document.addEventListener("pointermove", e => {
    if (e.pointerType !== "mouse") return;
    mx = e.clientX; my = e.clientY;
    if (quiet) { if (Math.hypot(e.clientX - quiet.x, e.clientY - quiet.y) < 6) return; quiet = null; over(find(e.target)); }
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", hide);
  // a click or key press: out of the way until the mouse moves on
  document.addEventListener("pointerdown", e => { hide(); hidAt = 0; quiet = e.pointerType === "mouse" ? { x: e.clientX, y: e.clientY } : null; }, true);
  document.addEventListener("keydown", hide, true);
  document.addEventListener("scroll", hide, { capture: true, passive: true });
  window.addEventListener("blur", hide);
  document.addEventListener("focusin", e => { if (e.target.matches?.("button:focus-visible")) over(find(e.target), true); });
  document.addEventListener("focusout", hide);
  new MutationObserver(() => { if (on && !on.isConnected) redrawn(); }).observe(document.documentElement, { childList: true, subtree: true });
})();
