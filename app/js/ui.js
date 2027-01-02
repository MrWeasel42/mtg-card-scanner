/* Shell: icons, router, app bar, bottom bar, sheets, the full-card viewer, autocomplete, and shared helpers. */
"use strict";

// ------------------------------------------------------------------------------------------------ icons (Material)
const IC = {
  home: "M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z",
  search: "M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z",
  camera: "M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM9 2 7.17 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2h-3.17L15 2H9zm3 15c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5z",
  decks: "M2.53 19.65l1.34.56v-9.03l-2.43 5.86c-.41 1.02.08 2.19 1.09 2.61zm19.5-3.7L17.07 3.98c-.31-.75-1.04-1.21-1.81-1.23-.26 0-.53.04-.79.15L7.1 5.95c-.75.31-1.21 1.03-1.23 1.8-.01.27.04.54.15.8l4.96 11.97c.31.76 1.05 1.22 1.83 1.23.26 0 .52-.05.77-.15l7.36-3.05c1.02-.42 1.51-1.59 1.09-2.6zM7.88 8.75c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm-2 11c0 1.1.9 2 2 2h1.45l-3.45-8.34v6.34z",
  collection: "M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 10l-2.5-1.5L15 12V4h5v8z",
  back: "M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z",
  more: "M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z",
  add: "M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z", remove: "M19 13H5v-2h14v2z",
  close: "M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z",
  flip: "M12 6v3l4-4-4-4v3c-4.42 0-8 3.58-8 8 0 1.57.46 3.03 1.24 4.26L6.7 14.8A5.87 5.87 0 0 1 6 12c0-3.31 2.69-6 6-6zm6.76 1.74L17.3 9.2c.44.84.7 1.79.7 2.8 0 3.31-2.69 6-6 6v-3l-4 4 4 4v-3c4.42 0 8-3.58 8-8 0-1.57-.46-3.03-1.24-4.26z",
  tune: "M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z",
  sort: "M3 18h6v-2H3v2zM3 6v2h18V6H3zm0 7h12v-2H3v2z",
  grid: "M3 3v8h8V3H3zm6 6H5V5h4v4zm-6 4v8h8v-8H3zm6 6H5v-4h4v4zm4-16v8h8V3h-8zm6 6h-4V5h4v4zm-6 4v8h8v-8h-8zm6 6h-4v-4h4v4z",
  list: "M3 14h4v-4H3v4zm0 5h4v-4H3v4zM3 9h4V5H3v4zm5 5h13v-4H8v4zm0 5h13v-4H8v4zM8 5v4h13V5H8z",
  heart: "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z",
  share: "M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z",
  menu: "M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z",
  folder: "M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z",
  box: "M20 2H4c-1 0-2 .9-2 2v3.01c0 .72.43 1.34 1 1.69V20c0 1.1 1.1 2 2 2h14c.9 0 2-.9 2-2V8.7c.57-.35 1-.97 1-1.69V4c0-1.1-1-2-2-2zm-5 12H9v-2h6v2zm5-7H4V4h16v3z",
  settings: "M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z",
  gavel: "M1 21h12v2H1zM5.245 8.07l2.83-2.827 14.14 14.142-2.828 2.828zM12.317 1l5.657 5.656-2.83 2.83-5.654-5.66zM3.825 9.485l5.657 5.657-2.828 2.828-5.657-5.657z",
  swap: "M6.99 11 3 15l3.99 4v-3H14v-2H6.99v-3zM21 9l-3.99-4v3H10v2h7.01v3L21 9z",
  download: "M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z", upload: "M9 16h6v-6h4l-7-7-7 7h4zm-4 2h14v2H5z",
  check: "M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z", chev: "M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z",
  chart: "M5 9.2h3V19H5zM10.6 5h2.8v14h-2.8zm5.6 8H19v6h-2.8z",
  libadd: "M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-1 9h-4v4h-2v-4H9V9h4V5h2v4h4v2z",
  sync: "M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46A7.93 7.93 0 0 0 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74A7.93 7.93 0 0 0 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z",
  dice: "M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM7.5 18c-.83 0-1.5-.67-1.5-1.5S6.67 15 7.5 15s1.5.67 1.5 1.5S8.33 18 7.5 18zm0-9C6.67 9 6 8.33 6 7.5S6.67 6 7.5 6 9 6.67 9 7.5 8.33 9 7.5 9zm4.5 4.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm4.5 4.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm0-9c-.83 0-1.5-.67-1.5-1.5S15.67 6 16.5 6s1.5.67 1.5 1.5S17.33 9 16.5 9z",
  sword: "M6.92 5H5l9 9 1-.94m4.96 6.06-.84.84a.996.996 0 0 1-1.41 0l-3.12-3.12-2.68 2.66-1.41-1.41 1.42-1.42L3 7.75V3h4.75l8.92 8.92 1.42-1.42 1.41 1.41-2.67 2.67 3.12 3.12c.4.4.4 1.03.01 1.42z",
  wish: "M17 3H7c-1.1 0-1.99.9-1.99 2L5 21l7-3 7 3V5c0-1.1-.9-2-2-2z",
  copy: "M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z",
  edit: "M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a.996.996 0 0 0 0-1.41l-2.34-2.34a.996.996 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z",
  trash: "M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z",
  inbox: "M20 3H4c-1.1 0-2 .9-2 2v7c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 6h-4c0 1.62-1.38 3-3 3s-3-1.38-3-3H4V5h16v4zm-5 7h6v3c0 1.1-.9 2-2 2H5c-1.1 0-2-.9-2-2v-3h6c0 1.66 1.34 3 3 3s3-1.34 3-3z",
  filter: "M10 18h4v-2h-4v2zM3 6v2h18V6H3zm3 7h12v-2H6v2z", caret: "M7 10l5 5 5-5z",
  up: "M4 12l1.41 1.41L11 7.83V20h2V7.83l5.58 5.59L20 12l-8-8-8 8z", down: "M20 12l-1.41-1.41L13 16.17V4h-2v12.17l-5.58-5.59L4 12l8 8 8-8z",
  globe: "M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zm6.93 6h-2.95a15.65 15.65 0 0 0-1.38-3.56A8.03 8.03 0 0 1 18.92 8zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14C4.1 13.36 4 12.69 4 12s.1-1.36.26-2h3.38c-.08.66-.14 1.32-.14 2s.06 1.34.14 2H4.26zm.82 2h2.95c.32 1.25.78 2.45 1.38 3.56A7.987 7.987 0 0 1 5.08 16zm2.95-8H5.08a7.987 7.987 0 0 1 4.33-3.56A15.65 15.65 0 0 0 8.03 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66c-.09-.66-.16-1.32-.16-2s.07-1.35.16-2h4.68c.09.65.16 1.32.16 2s-.07 1.34-.16 2zm.25 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95a8.03 8.03 0 0 1-4.33 3.56zM16.36 14c.08-.66.14-1.32.14-2s-.06-1.34-.14-2h3.38c.16.64.26 1.31.26 2s-.1 1.36-.26 2h-3.38z",
  book: "M21 5c-1.11-.35-2.33-.5-3.5-.5-1.95 0-4.05.4-5.5 1.5-1.45-1.1-3.55-1.5-5.5-1.5S2.45 4.9 1 6v14.65c0 .25.25.5.5.5.1 0 .15-.05.25-.05C3.1 20.45 5.05 20 6.5 20c1.95 0 4.05.4 5.5 1.5 1.35-.85 3.8-1.5 5.5-1.5 1.65 0 3.35.3 4.75 1.05.1.05.15.05.25.05.25 0 .5-.25.5-.5V6c-.6-.45-1.25-.75-2-1zm0 13.5c-1.1-.35-2.3-.5-3.5-.5-1.7 0-4.15.65-5.5 1.5V8c1.35-.85 3.8-1.5 5.5-1.5 1.2 0 2.4.15 3.5.5v11.5z",
  info: "M11 7h2v2h-2zm0 4h2v6h-2zm1-9C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z",
  star: "M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z",
  newfolder: "M20 6h-8l-2-2H4c-1.11 0-1.99.89-1.99 2L2 18c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-1 8h-3v3h-2v-3h-3v-2h3V9h2v3h3v2z",
  lockopen: "M12 17c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm6-9h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6h1.9c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm0 12H6V10h12v10z",
  lock: "M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z",
  cart: "M7 18c-1.1 0-1.99.9-1.99 2S5.9 22 7 22s2-.9 2-2-.9-2-2-2zM1 2v2h2l3.6 7.59-1.35 2.45c-.16.28-.25.61-.25.96 0 1.1.9 2 2 2h12v-2H7.42c-.14 0-.25-.11-.25-.25l.03-.12.9-1.63h7.45c.75 0 1.41-.41 1.75-1.03l3.58-6.49A1.003 1.003 0 0 0 20 4H5.21l-.94-2H1zm16 16c-1.1 0-1.99.9-1.99 2s.89 2 1.99 2 2-.9 2-2-.9-2-2-2z",
  save: "M17 3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V7l-4-4zm-5 16c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3zm3-10H5V5h10v4z",
  help: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 17h-2v-2h2v2zm2.07-7.75-.9.92C13.45 12.9 13 13.5 13 15h-2v-.5c0-1.1.45-2.1 1.17-2.83l1.24-1.26c.37-.36.59-.86.59-1.41 0-1.1-.9-2-2-2s-2 .9-2 2H8c0-2.21 1.79-4 4-4s4 1.79 4 4c0 .88-.36 1.68-.93 2.25z",
  exmore: "M16.59 8.59 12 13.17 7.41 8.59 6 10l6 6 6-6z", exless: "M12 8l-6 6 1.41 1.41L12 10.83l4.59 4.58L18 14z",
  unfold: "M12 5.83 15.17 9l1.41-1.41L12 3 7.41 7.59 8.83 9 12 5.83zm0 12.34L8.83 15l-1.41 1.41L12 21l4.59-4.59L15.17 15 12 18.17z",
  history: "M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42A8.954 8.954 0 0 0 13 21a9 9 0 0 0 0-18zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z",
  people: "M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5s-3 1.34-3 3 1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z",
  checkc: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z",
  flash: "M7 2v11h3v9l7-12h-4l4-8z",
  sets: "M20 6h-8l-2-2H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-1 8h-3v3h-2v-3h-3v-2h3V9h2v3h3v2z",
};
const icon = (k, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24"><path d="${IC[k] || ""}"/></svg>`;

// ------------------------------------------------------------------------------------------------ router
const V = {};
let route = { v: "home", arg: null }, history_ = [];
const TABS = ["home", "search", "collection", "decks", "scan", "friends"];
function go(v, arg = null, push = true) {
  if (WINAPP && v === "life") v = "home";
  if (TABS.includes(v) && !arg) history_ = [];
  else if (push && (route.v !== v || route.arg !== arg)) history_.push(route);
  route = { v, arg }; location.hash = arg ? `${v}/${encodeURIComponent(arg)}` : v;
  closeViewer(); draw(); window.scrollTo(0, 0);
}
function back() { const r = history_.pop(); if (r) { route = r; location.hash = r.arg ? `${r.v}/${encodeURIComponent(r.arg)}` : r.v; draw(); } else go("home", null, false); }
/** What the page on screen was drawn from. A sync that brought nothing new (nearly all of them) leaves the page alone. */
let DRAWN = "";
const drawnFrom = () => [Store.ver, Sync.busy, Sync.error, Sync.partial?.(), new Date().toDateString()].join();
function draw() {
  DRAWN = drawnFrom();
  if (!Sync.user && !OPEN_VIEWS.includes(route.v)) return drawShell(V.login(), "login");
  let html;
  try { html = V[route.v] ? V[route.v](route.arg) : V.home(); }
  catch (e) { console.error(e); drawShell(brokenHtml(), route.v); if (e instanceof ReferenceError) mendApp(); return; }
  drawShell(html, route.v);
  V[route.v]?.after?.(route.arg);
  scanKeep(route.v === "scan");
}
/** A page that can't be drawn says so. Without this a tap on it did nothing at all. */
const brokenHtml = () => `<div class="empty">${icon("sync")}This page didn't load right.<div style="margin-top:14px"><button class="btn primary" onclick="mendApp(true)">Reload the app</button></div></div>`;
/** Something the page needs is missing: the browser started an older copy of index.html with newer scripts. Get both again
    and restart, by itself at most once every 10 minutes. */
async function mendApp(asked = false) {
  if (!asked) try { if (Date.now() - (+sessionStorage.getItem("mended") || 0) < 6e5) return; sessionStorage.setItem("mended", Date.now()); } catch { return; }
  try {
    const page = await fetch("/", { cache: "reload" }); if (!page.ok) throw new Error(page.status);
    if (window.caches) await (await caches.open("schmidt-tcg")).put("/", page);
  } catch (e) { console.warn("reload", e); if (!asked) return; }
  location.reload();
}
function redraw() { const a = document.activeElement, y = window.scrollY, f = a?.id, txt = a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.type !== "checkbox" ? a.value : null;
  draw(); window.scrollTo(0, y);
  if (f && $("#" + f)) { const e = $("#" + f); if (txt != null && e.value !== txt) e.value = txt; e.focus(); try { e.setSelectionRange(e.value.length, e.value.length); } catch { /* not text */ } } }
/** Refresh the page behind an open sheet or card popup, without touching the sheet (the box you're typing in, its scroll). */
function redrawBehind(top = false) {
  if (!$("#sheet") && !$(".peek")) return redraw();
  const m = $("main"), y = window.scrollY; if (!m || !V[route.v]) return;
  m.innerHTML = V[route.v](route.arg); V[route.v].after?.(route.arg); window.scrollTo(0, top ? 0 : y);
}
// six at most on a phone: settings are behind the gear on Home there
const NAV = () => CANSCAN
  ? [["home", "home", "Home"], ["search", "search", "Search"], ["collection", "inbox", "Collection"], ["decks", "decks", "Decks"], ["scan", "camera", "Scan"], ["friends", "people", "Friends"]]
  : [["home", "home", "Home"], ["search", "search", "Search"], ["collection", "inbox", "Collection"], ["decks", "decks", "Decks"], ["import", "upload", "Import"], ["friends", "people", "Friends"], ["settings", "settings", "Account"]];
const TITLES = { home: "Schmidt TCG", collection: "Collection", decks: "Decks", scan: "Scan", life: "Life", rules: "Rules",
  trade: "Trade", settings: "Settings", import: "Import / export", scanlog: "Scan log" };
const NAV_OF = { card: "search", set: "search", folder: "collection", cfilter: "collection", deck: "decks", shared: "decks", deckfolder: "decks", dsearch: "decks", life: "home", rules: "home", trade: "home", settings: "home", import: "collection", wishcheck: "collection", extras: "collection", packs: "collection", opened: "collection", label: "collection", trades: "home", games: "home", friend: "friends", flib: "friends", badges: "friends", fbadges: "friends", fdecks: "friends", fdeck: "friends", ftrades: "friends", ftrade: "friends", ftnew: "friends", scanlog: "home" };
const NO_BAR = ["search", "card", "login", "scan", "home"];        // views with their own top (search bar, card art)
const OPEN_VIEWS = ["login", "shared", "friend"];                      // pages that work without signing in
const syncBad = () => `<span class="bad" title="${esc(`Couldn't sync: ${Sync.error}. Click to try again`)}">${icon("sync", "s")}</span>`;
function drawShell(body, v) {
  const navKey = NAV().some(([k]) => k === v) ? v : NAV_OF[v] || v;      // Import and Account have their own buttons on the web
  const st = !Sync.user ? "" : Sync.busy ? `<span class="spinner" style="width:14px;height:14px;border-width:2px"></span>`
    : Sync.error ? syncBad() : "";
  const sub = history_.length && !TABS.includes(v);
  const t = V[v]?.title?.(route.arg) ?? esc(TITLES[v] ?? "");
  const bar = NO_BAR.includes(v) ? "" : `<header class="appbar"><div>${sub ? `<button class="ib" onclick="back()" title="Back">${icon("back")}</button>` : ""}</div>
      <div class="title">${t}</div><div class="end"><span class="sync" onclick="Sync.run()">${st}</span>${V[v]?.actions?.(route.arg) || ""}</div></header>`;
  const said = $("#toast"), upd = $("#updbox"), wish = $("#wishbar");      // a message on screen, the update banner and the wishlist question survive the redraw
  document.body.innerHTML = `${bar}<main>${body}</main>
    ${Sync.user ? `<nav class="tabs">${NAV().map(([k, i, l]) => `<button class="${navKey === k ? "on" : ""}" onclick="go('${k}')"><span class="pill">${icon(i)}${k === "friends" && window.ftrTodo?.() ? `<i class="nb" title="Trades waiting for you">${ftrTodo()}</i>` : ""}</span>${l}</button>`).join("")}</nav>` : ""}
    <div id="toast" hidden></div>`;
  if (said) $("#toast").replaceWith(said);
  if (upd) document.body.appendChild(upd);
  if (wish) document.body.appendChild(wish); window.wlBar?.();
}
// phone status bar / gesture bar sizes from the Android app (edge to edge, like ManaBox); an iPhone gets them from env() in app.css
function setInsets(j) {
  try { const o = typeof j === "string" ? JSON.parse(j) : j; const r = document.documentElement.style;
    const k = window.UI_SCALE || 1;                                    // insets come in screen px; the page is scaled
    r.setProperty("--sat", (o.top || 0) / k + "px"); r.setProperty("--sab", (o.bottom || 0) / k + "px"); r.setProperty("--sal", "0px"); r.setProperty("--sar", "0px"); } catch { /* not on the phone */ }
}
if (typeof NativeBridge !== "undefined" && NativeBridge.insets) setInsets(NativeBridge.insets());
if (!PHONE && !WINAPP) document.documentElement?.classList?.add("web");      // sizes for the site on a phone: see the end of app.css
Sync.on(() => {
  if (!Sync.user || route.v === "login") return draw();
  const s = $(".appbar .sync"); if (s) s.innerHTML = Sync.busy ? `<span class="spinner" style="width:14px;height:14px;border-width:2px"></span>` : Sync.error ? syncBad() : "";
  if (!Sync.busy && ["home", "collection", "folder", "decks", "deck", "shared", "opened", "proxies"].includes(route.v) && !document.activeElement?.matches("input,textarea,select") && !$("#sheet") && !$("#viewer") && !$(".peek") && !(route.v === "deck" && DV.q.trim()) && drawnFrom() !== DRAWN) redraw();
});
window.addEventListener("hashchange", () => {
  const [v, a] = location.hash.slice(1).split("/"); const arg = a ? decodeURIComponent(a) : null;
  if (v && (v !== route.v || arg !== route.arg)) { route = { v, arg }; draw(); }
});

// ------------------------------------------------------------------------------------------------ sheets
/** back: what the back arrow, a tap outside and the phone's back button do instead of closing (a step inside another
    sheet). dock: keep the page beside or above the sheet visible, for sheets that change it as you go. */
function sheet(html, onclick, { back = null, dock = false } = {}) {
  closeSheet();
  const d = document.createElement("div"); d.id = "sheet"; d._back = back; if (dock) d.classList.add("dock");
  d.innerHTML = `<div class="box">${html}</div>`;
  d.addEventListener("click", e => { if (e.target === d || e.target.closest("[data-back]")) sheetBack(); else onclick?.(e); });
  document.body.appendChild(d);
  return d;
}
function closeSheet() { $("#sheet")?.remove(); }
function sheetBack() { const f = $("#sheet")?._back; if (f) f(); else closeSheet(); }
const backBtn = () => `<span class="l"><button class="ib" data-back="1" aria-label="Back">${icon("back")}</button></span>`;
/** A bottom-sheet menu: items [[key, iconKey, label, extraClass]]; resolves with the key picked. */
function menu(title, items) {
  return new Promise(ok => sheet(`${title ? `<div class="shead" style="margin:-14px -18px 8px">${esc(title)}</div>` : ""}<div class="menu">${items.map(([k, i, l, c]) => `<div class="mi ${c || ""}" data-k="${k}">${icon(i)}<span>${l}</span></div>`).join("")}</div>`,
    e => { const m = e.target.closest("[data-k]"); if (m) { closeSheet(); ok(m.dataset.k); } }));
}
/** A menu that drops down from its button. The button sits in a .drop; items [[icon, label (html), onclick, small text (html)]]. */
function dropDown(btn, items) {
  const shut = () => { box.remove(); btn.setAttribute("aria-expanded", "false"); document.removeEventListener("click", out, true); document.removeEventListener("keydown", key, true); };
  const out = e => { if (!box.contains(e.target) && !btn.contains(e.target)) shut(); };
  const key = e => { if (e.key === "Escape") { shut(); btn.focus(); } };
  const old = btn.parentElement.querySelector(".dropbox"); if (old) return old.shut();
  const box = document.createElement("div"); box.className = "dropbox menu"; box.shut = shut;
  box.innerHTML = items.map(([i, l, , s]) => `<button class="mi">${icon(i)}<span class="grow">${l}</span>${s ? `<span class="muted small">${s}</span>` : ""}</button>`).join("");
  box.onclick = e => { const b = e.target.closest(".mi"); if (b) { const fn = items[[...box.children].indexOf(b)][2]; shut(); fn(); } };
  btn.parentElement.append(box); box.scrollIntoView({ block: "nearest" }); btn.setAttribute("aria-expanded", "true");
  document.addEventListener("click", out, true); document.addEventListener("keydown", key, true);
}
/** ManaBox-style picker: a titled list with the current choice highlighted. items [[value, label, iconHtml]].
    back: show a back arrow; going back resolves with null. */
function pick(title, items, current, { back = false, dock = false } = {}) {
  return new Promise(ok => {
    const d = sheet(`<div class="shead">${back ? backBtn() : ""}${esc(title)}</div><div class="pick" style="padding:8px 0">${items.map(([v, l, ic]) => `<div class="pi ${String(v) === String(current) ? "on" : ""}" data-v="${esc(v)}">${ic || ""}<span>${l}</span></div>`).join("")}</div>`,
      e => { const m = e.target.closest("[data-v]"); if (m) { closeSheet(); ok(m.dataset.v); } }, { dock, back: back ? () => { closeSheet(); ok(null); } : null });
    d.querySelector(".box").classList.add("list0");
  });
}
/** " · Surge foil · Full art": what sets a printing apart, after its set and number. */
const printLooks = p => { const ls = [...(p.looks || [])]; if (p.finishes?.length && !p.finishes.includes("nonfoil") && !ls.some(l => / foil$|^Etched$/.test(l))) ls.push("Foil only"); return ls.map(l => " · " + esc(l)).join(""); };
/** The set picked for a search: a button to pick one, or its name with an × to drop it. */
const setChip = (code, name, onPick, onDrop) => `<div class="setpick">${code ? `<span class="ftag"><button class="fl" ${onPick} title="Pick another set">${setIcon(code)} ${esc(name)}</button><button class="fx" ${onDrop} title="Any set">${icon("close", "s")}</button></span>` : `<button class="chip" ${onPick} title="Only show cards from one set">${icon("filter", "s")} Pick a set</button>`}</div>`;
/** Pick a set by typing its name or code. sets: [{ code, name, n }] or a promise of it. Resolves { code, name }, or null when backed out. */
function pickSet(sets, current = "", { dock = false, count = n => `${n} cards` } = {}) {
  return new Promise(ok => {
    let all = null, bad = false; const done = v => { closeSheet(); ok(v); };
    const d = sheet(`<div class="pphead"><div class="shead">${backBtn()}Pick a set</div><div class="searchbar">${icon("search")}<input id="psq" placeholder="Set name or code" autocomplete="off" enterkeyhint="search"></div></div><div class="pick" id="psr"></div>`,
      e => { const m = e.target.closest("[data-v]"); if (m) done(all.find(s => s.code === m.dataset.v)); }, { dock, back: () => done(null) });
    d.querySelector(".box").classList.add("list0", "prints"); const inp = d.querySelector("#psq"), list = d.querySelector("#psr");
    const draw = () => {
      if (!all) return list.innerHTML = `<div class="empty"><span class="spinner"></span></div>`;
      const q = normName(inp.value), at = s => { const c = normName(s.code), n = normName(s.name); return !q ? 0 : c === q ? 0 : n.startsWith(q) ? 1 : c.startsWith(q) ? 2 : q.split(" ").every(w => (" " + n).includes(" " + w)) ? 3 : -1; };
      const hits = all.map((s, i) => [at(s), i, s]).filter(x => x[0] >= 0).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      list.innerHTML = hits.slice(0, 150).map(([, , s]) => `<div class="pi ${s.code === current ? "on" : ""}" data-v="${esc(s.code)}">${setIcon(s.code)}<span class="grow">${esc(s.name)} <span class="muted small">${esc(s.code)}</span></span>${s.n ? `<span class="muted small">${count(s.n)}</span>` : ""}</div>`).join("") || `<div class="empty">${bad ? "Couldn't load the sets. Try again in a moment." : "No set matches that."}</div>`;
    };
    inp.oninput = draw; inp.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); if (inp.value.trim()) list.querySelector("[data-v]")?.click(); } };
    draw(); setTimeout(() => inp.focus(), 60);
    Promise.resolve(sets).catch(() => []).then(s => { all = s || []; bad = !all.length; if (d.isConnected) draw(); });
  });
}
/** "Choose a printing" with a card thumbnail, set and number, price, and where your copies are, for each printing (add
    screen, decks, trade). mine: the printings you own come first (decks). */
function pickPrinting(ps, current, price = p => money(Cards.price(p)), { dock = false, mine = false } = {}) {
  const row = p => `<div class="pi ${p.id === current ? "on" : ""}" data-v="${esc(p.id)}"><span class="pthumb" style="background-image:url('${esc(p.image || cardImg(p.id))}')"></span><span><span class="pp"><span class="pt">${esc(p.setName || p.setCode)}</span><span class="ps">${setIcon(p.setCode)} ${esc((p.setCode || "").toUpperCase())} #${esc(p.number)}${printLooks(p)}</span>${ownPrint(p).here ? `<span class="po">${ownPlaceMarks(p)}</span>` : ""}${altTag(p)}</span><span class="ppr">${price(p)}</span></span></div>`;
  return new Promise(ok => {
    let shown = 60, loading = Cards._more.has(ps), failed = false;
    const done = v => { closeSheet(); ok(v); };
    const d = sheet(`<div class="pphead"><div class="shead">${backBtn()}Choose a printing</div>
      ${ps.length > 5 ? `<div class="searchbar">${icon("search")}<input id="ppq" placeholder="Set, number or surge foil…" autocomplete="off" enterkeyhint="search"><button class="ib" id="ppx" title="Clear" hidden>${icon("close")}</button></div>` : ""}</div>
      <div class="pick" id="ppr"></div>`, e => {
      if (e.target.closest("#ppx")) { inp.value = ""; typed(); return inp.focus(); }
      if (e.target.closest("#ppagain")) { load(); return draw(); }
      const m = e.target.closest("[data-v]"); if (m) done(m.dataset.v);
    }, { dock, back: () => done(null) });
    const box = d.querySelector(".box"), list = d.querySelector("#ppr"), inp = d.querySelector("#ppq");
    box.classList.add("list0", "prints");
    const draw = () => {
      const q = inp?.value.trim() || "", hits = filterPrints(q, mine ? ownFirst(ps) : ps);
      list.innerHTML = hits.slice(0, shown).map(row).join("")
        + (loading ? `<div class="empty"><span class="spinner"></span> ${hits.length ? "Loading more printings" : "Checking every printing"}…</div>`
          : failed ? `<div class="empty">Couldn't load every printing. <button class="btn tonal small" id="ppagain">Try again</button></div>`
          : hits.length ? "" : `<div class="empty">No printing matches "${esc(q)}".</div>`);
      list._n = hits.length;
    };
    const typed = () => { d.querySelector("#ppx").hidden = !inp.value; shown = 60; draw(); box.scrollTop = 0; };
    const load = () => { loading = true; failed = false;
      Cards.morePrintings(ps, () => { if (!d.isConnected) return false; draw(); }).catch(() => { failed = true; }).then(() => { loading = false; if (d.isConnected) draw(); }); };
    if (inp) { inp.oninput = typed; inp.onkeydown = e => { if (e.key === "Enter" && inp.value.trim()) { e.preventDefault(); list.querySelector("[data-v]")?.click(); } };
      if (window.matchMedia?.("(hover: hover)").matches) setTimeout(() => inp.focus(), 60); }
    box.addEventListener("scroll", () => { if (shown < list._n && box.scrollTop + box.clientHeight > box.scrollHeight - 1200) { shown += 60; draw(); } });
    draw(); if (loading) load();
  });
}
const dropBtn = (label, onclick, { icon: ic = "", cls = "", tip = "" } = {}) => `<button class="drop-btn ${cls}" ${tip ? `title="${esc(tip)}"` : ""} onclick="${onclick}">${ic}<span>${label}</span><span class="caret"></span></button>`;
const sw = (on, onclick) => `<button class="sw ${on ? "on" : ""}" onclick="${onclick}" aria-pressed="${!!on}"></button>`;
const cb = (on, onclick) => `<button class="cb ${on ? "on" : ""}" onclick="${onclick}" aria-pressed="${!!on}"></button>`;
/** Expanding FAB menu (New deck / Import / New folder…): items [[label, iconKey, fnName]]. */
function fabMenu(items) {
  const d = document.createElement("div"); d.className = "fabmenu";
  d.innerHTML = `<div class="items">${items.map(([l, i, f], k) => `<div class="it" data-k="${k}"><span>${esc(l)}</span><b>${icon(i)}</b></div>`).join("")}</div>
    <div class="fabs"><button class="fab" title="Close">${icon("close")}</button></div>`;
  d.onclick = e => { const it = e.target.closest("[data-k]"); d.remove(); if (it) window[items[+it.dataset.k][2]]?.(); };
  document.body.appendChild(d);
}
/** Card images straight from Scryfall's image CDN by card id (no lookup needed). */
const cardImg = (id, kind = "normal") => id && /^[0-9a-f-]{36}$/.test(id) ? `https://cards.scryfall.io/${kind}/front/${id[0]}/${id[1]}/${id}.jpg` : "";
const COLOR_HEX = { W: "#f4efc0", U: "#6b8cff", B: "#4a4a4c", R: "#ff6b63", G: "#7bd14f", C: "#d0d0d0", M: "#d4b274" };
const colorPips = (cs, cls = "") => ["W", "U", "B", "R", "G"].filter(k => (cs || "").includes(k)).map(k => `<i class="ms ms-${k.toLowerCase()} ms-cost ms-shadow ${cls}"></i>`).join("") || "";
/** A pie chart as SVG. data [{v, c, label}]; labels: names shown in pills on the bigger slices. */
function pie(data, { size = 300, labels = false } = {}) {
  const tot = data.reduce((t, d) => t + d.v, 0); if (!tot) return `<div class="empty small">Nothing yet</div>`;
  const R = size * 0.32, cx = size / 2, cy = size / 2; let a = -Math.PI / 2, out = "", pills = "";
  for (const d of data.filter(d => d.v)) {
    const da = d.v / tot * Math.PI * 2, a2 = a + da, big = da > Math.PI ? 1 : 0;
    const p = (ang, r = R) => `${cx + r * Math.cos(ang)},${cy + r * Math.sin(ang)}`;
    out += da >= Math.PI * 2 - 1e-6 ? `<circle cx="${cx}" cy="${cy}" r="${R}" fill="${d.c}" stroke="#1f1f1f" stroke-width="3"/>`
      : `<path d="M${cx},${cy} L${p(a)} A${R},${R} 0 ${big} 1 ${p(a2)} Z" fill="${d.c}" stroke="#1f1f1f" stroke-width="3" stroke-linejoin="round"/>`;
    if (labels && d.label && d.v / tot > 0.12) { const [x, y] = p(a + da / 2, R * 1.02).split(",").map(Number); const w = d.label.length * 8.6 + 22;
      pills += `<g><rect x="${x - w / 2}" y="${y - 15}" width="${w}" height="30" rx="15" fill="#111"/><text x="${x}" y="${y + 5.5}" fill="#eee" font-size="15" text-anchor="middle">${esc(d.label)}</text></g>`; }
    a = a2;
  }
  return `<svg class="pie" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${out}${pills}</svg>`;
}
const legend = data => `<div class="legend">${data.filter(d => d.v).map(d => `<span><i style="background:${d.c}"></i>${esc(d.label)} ${typeof d.v === "number" ? d.v : esc(d.v)}</span>`).join("")}</div>`;
/** A ring of colored segments with a label inside (collection value). */
function donut(parts, inner) {
  const tot = parts.reduce((t, p) => t + p.v, 0) || 1, C = 2 * Math.PI * 44; let off = 0;
  const segs = parts.filter(p => p.v > 0).map(p => { const len = p.v / tot * C, gap = parts.filter(x => x.v > 0).length > 1 ? 1.4 : 0;
    const s = `<circle cx="50" cy="50" r="44" fill="none" stroke="${p.c}" stroke-width="5" stroke-dasharray="${Math.max(0, len - gap)} ${C}" stroke-dashoffset="${-off}"/>`; off += len; return s; }).join("");
  return `<div class="donut"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" fill="none" stroke="var(--s3)" stroke-width="5"/><circle cx="50" cy="50" r="40.5" fill="var(--s2)" stroke="#3a3a3a" stroke-width=".6"/>${segs}</svg><div class="mid">${inner}</div></div>`;
}
/** $4.59K style for big numbers. */
const moneyK = v => v == null ? "–" : v >= 100 && v < 1000 ? "$" + Math.round(v) : v >= 10000 ? "$" + (v / 1000).toFixed(1).replace(/\.0$/, "") + "K" : v >= 1000 ? "$" + (v / 1000).toFixed(2) + "K" : money(v);
const usDate = d => { if (!d) return ""; const [y, m, dd] = String(d).slice(0, 10).split("-"); return `${+m}/${+dd}/${y}`; };
function ask(title, value = "", placeholder = "") {
  return new Promise(ok => {
    sheet(`<h2 style="margin-top:0">${esc(title)}</h2><input id="askv" value="${esc(value)}" placeholder="${esc(placeholder)}"><div class="row" style="margin-top:14px;justify-content:flex-end"><button class="btn text" data-a="0">Cancel</button><button class="btn primary" data-a="1">OK</button></div>`,
      e => { const b = e.target.closest("[data-a]"); if (!b) return; const v = $("#askv").value.trim(); closeSheet(); ok(b.dataset.a === "1" ? v : null); });
    setTimeout(() => $("#askv")?.focus(), 50);
  });
}
function confirmBox(title, text, yes = "OK") {
  return new Promise(ok => sheet(`<h2 style="margin-top:0">${esc(title)}</h2><p class="muted">${esc(text)}</p><div class="row" style="justify-content:flex-end"><button class="btn text" data-a="0">Cancel</button><button class="btn primary" data-a="1">${esc(yes)}</button></div>`,
    e => { const b = e.target.closest("[data-a]"); if (b) { closeSheet(); ok(b.dataset.a === "1"); } }));
}

// the card viewer (viewCard) and closeViewer live in cardpop.js: one popup for every card in the app

// ------------------------------------------------------------------------------------------------ card-name autocomplete
function sugBox(id, placeholder, onpick, value = "") {
  return `<div class="sug" data-onpick="${onpick}"><input id="${id}" data-sugin autocomplete="off" placeholder="${esc(placeholder)}" value="${esc(value)}"><div class="drop" hidden></div></div>`;
}
let sugTimer = null;
document.addEventListener("input", e => {
  const inp = e.target.closest?.("[data-sugin]"); if (!inp || true) return;   // replaced by cardFind (kept for reference)
  clearTimeout(sugTimer);
  sugTimer = setTimeout(async () => {
    const q = inp.value, drop = inp.parentElement.querySelector(".drop");
    const names = await Cards.autocomplete(q).catch(() => []);
    if (inp.value !== q) return;
    drop.innerHTML = names.map(n => `<div data-pick="${esc(n)}">${esc(n)}</div>`).join("");
    drop.hidden = !names.length;
  }, 160);
});
document.addEventListener("click", e => {
  const p = e.target.closest?.("[data-pick]");
  if (p) { const box = p.closest(".sug"), inp = box.querySelector("input"); box.querySelector(".drop").hidden = true; inp.value = ""; window[box.dataset.onpick]?.(p.dataset.pick); return; }
  if (!e.target.closest?.(".sug")) $$(".sug .drop").forEach(d => d.hidden = true);
});
document.addEventListener("keydown", e => {
  const inp = e.target.closest?.("[data-sugin]"); if (!inp || e.key !== "Enter") return;
  e.preventDefault(); const first = inp.parentElement.querySelector("[data-pick]"), box = inp.closest(".sug"), name = first ? first.dataset.pick : inp.value.trim();
  if (name) { inp.value = ""; box.querySelector(".drop").hidden = true; window[box.dataset.onpick]?.(name); }
});

// ------------------------------------------------------------------------------------------------ helpers shared by views
const FINISHES = [["nonfoil", "Normal"], ["foil", "Foil"], ["etched", "Etched"]];
const CONDITIONS = ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"];
const COND_SHORT = { "Near Mint": "NM", "Lightly Played": "LP", "Moderately Played": "MP", "Heavily Played": "HP", "Damaged": "DMG" };
/* What a played copy is worth. Scryfall has one price per printing, so LP, MP, HP and DMG copies use JustTCG's price for that
   exact printing, finish and condition (looked up 20 cards at a time, see condRefresh), kept in Store.meta.condPrices:
   {card id: {at, p: {nonfoil: {LP: [price, unix time]}}}}. No price there (or not in English): a share of the market price. */
const COND_SHARE = { LP: 0.85, MP: 0.7, HP: 0.5, DMG: 0.35 };                 // the same as the sorter's (rules.py, RunOptions.cs)
const isPlayed = x => !!COND_SHARE[COND_SHORT[x.condition]];
/** -> { p: price or null, est: true when it's a share of the market price, at: when it was looked up } */
function condPrice(id, finish, condition, market, lang = "en") {
  const k = COND_SHORT[condition]; if (!COND_SHARE[k]) return { p: market ?? null, est: false };
  const row = Store.meta.condPrices?.[id], hit = (lang || "en") === "en" && row?.p?.[finish || "nonfoil"]?.[k];
  return hit ? { p: hit[0], est: false, at: row.at } : { p: market == null ? null : Math.round(market * COND_SHARE[k] * 100) / 100, est: true, at: row?.at };
}
/** The price of one copy of a card in this finish and condition. */
const copyPrice = (c, finish = "nonfoil", condition = "Near Mint", lang = c?.lang) => condPrice(c?.id, finish, condition, Cards.price(c, finish), lang).p;
/** Where a played copy's price comes from, in words. */
function condNote(id, finish, condition, lang) {
  const k = COND_SHORT[condition]; if (!COND_SHARE[k]) return "";
  const q = condPrice(id, finish, condition, 1, lang), pct = Math.round(COND_SHARE[k] * 100);
  if (!q.est) return `${k} price from JustTCG, checked ${new Date(q.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
  return `Estimate: ${pct}% of the market price${q.at ? `. JustTCG has no ${k} price for it` : ""}`;
}
const folders = kind => Store.rows("folders").filter(f => !kind || f.kind === kind).sort((a, b) => (a.sort || 0) - (b.sort || 0) || a.name.localeCompare(b.name));
const folderName = id => Store.get("folders", id)?.name || "";
const KIND_LABEL = { binder: "Binder", list: "List", wishlist: "Wishlist", box: "Box", trade: "Trade binder", deckfolder: "Deck folder", deckbox: "Deck box" };
const KIND_ICON = { binder: "collection", list: "list", wishlist: "wish", box: "box", trade: "swap", deckfolder: "folder", deckbox: "decks" };
const artCrop = url => (url || "").replace("/normal/", "/art_crop/").replace("/large/", "/art_crop/");
function itemFromCard(c, extra = {}) {
  return { card_id: c.id, name: c.name, set_code: c.setCode, set_name: c.setName || "", number: c.number || "", rarity: c.rarity || "",
    type_line: c.typeLine || "", mana_value: c.manaValue ?? null, colors: c.colors || "", lang: c.lang || "en",
    price: copyPrice(c, extra.finish || "nonfoil", extra.condition, extra.lang || c.lang) ?? null, ...extra };
}
// ---- altered / misprint / signed: these make a copy special, so it stays on its own collection line
const MARKS = [["signed", "Signed"], ["altered", "Altered"], ["misprint", "Misprint"]];
const marksOf = x => ({ altered: !!x.altered, misprint: !!x.misprint, signed: !!x.signed, signed_by: x.signed ? (x.signed_by || "").trim() : "" });
const sameMarks = (a, b) => { if (a.grade || b.grade) return false; const x = marksOf(a), y = marksOf(b); return x.altered === y.altered && x.misprint === y.misprint && x.signed === y.signed && x.signed_by.toLowerCase() === y.signed_by.toLowerCase(); };
const isSpecial = i => !!(i.signed || i.altered || i.misprint || i.grade);
// ---- graded cards: items.grade = {co, g, tier, cert, v, n, from, to, at, my, est}. est = an estimate, while there are no sales (gradeEst).
//       Every slab is its own line: no two are the same.
const GRADERS = ["PSA", "BGS", "CGC", "TAG", "SGC", "ACE"];
/** The grades a company gives, as [value, name]. "10|pristine" = a 10 above its normal 10. */
function gradeList(co, now = "") {
  const tens = { PSA: [["10", "10 Gem Mint"]], BGS: [["10|black", "10 Black Label"], ["10|pristine", "10 Pristine"]], CGC: [["10|pristine", "10 Pristine"], ["10", "10 Gem Mint"]], SGC: [["10|pristine", "10 Pristine"], ["10", "10 Gem Mint"]], TAG: [["10|pristine", "10 Pristine"], ["10", "10 Gem Mint"]] }[co] || [["10", "10"]];
  const out = [...tens, ...(["PSA", "TAG"].includes(co) ? [] : [["9.5", "9.5"]]), ["9", "9"]]; for (let g = 8.5; g >= 1; g -= 0.5) out.push([String(g), String(g)]); out.push(["A", "Authentic, no grade"]);
  if (now && !out.some(([k]) => k === now)) out.unshift([now, now.replace("|", " ")]);
  return out;
}
const gradeVal = g => g ? g.g + (g.tier ? "|" + g.tier : "") : "";
const gradeKey = g => g ? `${g.co}|${g.g}|${g.tier || ""}` : "";
/** "TAG 10", "BGS 10 Black Label", "PSA Authentic". */
const gradeText = g => !g ? "" : `${g.co} ${g.g === "A" ? "Authentic" : g.g || "?"}${g.tier ? ` ${g.tier === "black" ? "Black Label" : "Pristine"}` : ""}`;
/** What a slab is worth: the value you typed, else the recent average for that grade, else an estimate. null = none is known. */
const gradeWorth = g => g?.my ?? g?.v ?? g?.est?.v ?? null;
const isEst = g => !!g && g.my == null && g.v == null && g.est?.v != null;
const gradeBare = g => ({ co: g.co, g: g.g, tier: g.tier || "", cert: g.cert || "", my: g.my ?? null });
/** The price of a collection line: a slab's own price; without one, what the card sells for ungraded. */
const linePrice = (i, c) => gradeWorth(i.grade) ?? copyPrice(c, i.finish, i.grade ? "Near Mint" : i.condition, i.lang);
/** Where its price comes from, in words. */
function gradeNote(g) {
  if (!g) return ""; const day = d => dayText(String(d).slice(0, 10));
  if (g.my != null) return "Your own value for it";
  if (g.v != null) return g.n === 1 ? `Only 1 recent ${gradeText(g)} sale: ${day(g.to)}` : `Average of the last ${g.n} ${gradeText(g)} sales, ${day(g.from)} to ${day(g.to)}`;
  if (isEst(g)) {
    const e = g.est, n = (k, one, many) => k ? `${k} ${k === 1 ? one : many}` : "", from = [n(e.s, "sale", "sales"), n(e.a, "asking price", "asking prices")].filter(Boolean).join(" and "), who = e.who.length > 1 ? e.who.slice(0, -1).join(", ") + " and " + e.who[e.who.length - 1] : e.who[0];
    const range = e.by === "least" ? `Estimate: at least ${money(e.v)}.` : e.lo < e.hi ? `Estimate, range ${money(e.lo)} to ${money(e.hi)}.` : "Estimate.";
    return `${range} No ${gradeText(g)} sales in the past year, so it's based on ${from} of ${who}.`;
  }
  return g.at ? `No ${gradeText(g)} sales found in the past year. This is the ungraded price.` : "No graded price yet. This is the ungraded price.";
}
/** Its page at the grading company, for the ones whose address is known. */
const certUrl = g => !g?.cert ? "" : { PSA: "https://www.psacard.com/cert/", TAG: "https://my.taggrading.com/card/", CGC: "https://www.cgccards.com/certlookup/" }[g.co] ? { PSA: "https://www.psacard.com/cert/", TAG: "https://my.taggrading.com/card/", CGC: "https://www.cgccards.com/certlookup/" }[g.co] + encodeURIComponent(g.cert) : "";
/** The Graded chip on the card form, and the slab's details under it. */
function gradeHtml(st) {
  const g = st.grade; if (!g) return `<div class="chips center" style="margin-top:8px"><button class="chip" data-grade="on" title="It's in a grading company's case">${icon("star", "s")} Graded</button></div>`;
  return `<div class="chips center" style="margin-top:8px"><button class="chip on" data-grade="off" title="Take the grade off">${icon("star", "s")} Graded</button></div>
    <div class="chips center" style="margin-top:10px">${[...GRADERS, ...(g.co && !GRADERS.includes(g.co) ? [g.co] : [])].map(c => `<button class="chip ${g.co === c ? "on" : ""}" data-gco="${esc(c)}">${esc(c)}</button>`).join("")}</div>
    <div class="row" style="gap:10px;margin-top:10px"><label class="f grow" style="flex-basis:0;min-width:0"><span>Grade</span><select id="gr_g">${gradeList(g.co, gradeVal(g)).map(([k, l]) => `<option value="${esc(k)}" ${gradeVal(g) === k ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
      <label class="f grow" style="flex-basis:0;min-width:0"><span>Cert number</span><input id="gr_c" autocomplete="off" value="${esc(g.cert || "")}"></label></div>
    <label class="f"><span>My own value <small class="muted">(leave empty to use the market)</small></span><input id="gr_my" inputmode="decimal" value="${g.my == null ? "" : (+g.my).toFixed(2)}"></label>
    ${certUrl(g) ? `<a class="btn text small" style="padding:0" href="${esc(certUrl(g))}" target="_blank" rel="noopener">See this cert at ${esc(g.co)} ›</a>` : ""}`;
}
/** Another company or grade: the old one's sales don't count for it. */
function gradeSet(g, to) { const next = { ...g, ...to }; return gradeKey(next) === gradeKey(g) ? next : gradeBare(next); }
function gradeRead(st) {
  const s = $("#gr_g"), c = $("#gr_c"), my = $("#gr_my"); if (!st.grade || !s) return;
  const [g, tier = ""] = s.value.split("|"), mine = my ? dollars(my.value) : null;
  st.grade = gradeSet(st.grade, { g, tier, cert: c ? c.value.trim() : st.grade.cert || "", my: mine != null && mine >= 0 ? mine : null });
}
function gradeTap(t, st) {
  if (t.dataset.grade) { st.grade = t.dataset.grade === "on" ? { co: "PSA", g: "10", tier: "", cert: "", my: null } : null; return; }
  const co = t.dataset.gco, has = gradeList(co).map(x => x[0]), v = gradeVal(st.grade), pick_ = has.includes(v) ? v : st.grade.g === "10" ? has.find(x => x === "10") || "10|pristine" : st.grade.g;
  const [g, tier = ""] = pick_.split("|"); st.grade = gradeSet(st.grade, { co, g, tier });
}
const signedText = i => i.signed_by ? "Signed by " + i.signed_by : "Signed";
/** The Signed / Altered / Misprint chips, plus who signed it. */
const marksHtml = st => `<div class="chips center" style="margin-top:10px">${MARKS.map(([k, l]) => `<button class="chip ${st[k] ? "on" : ""}" data-mark="${k}">${k === "signed" ? icon("edit", "s") + " " : ""}${l}</button>`).join("")}</div>
  ${st.signed ? `<label class="f" style="margin-top:10px"><span>Signed by</span><div class="row" style="gap:8px"><input id="mk_by" class="grow" value="${esc(st.signed_by || "")}" placeholder="The artist, an actor…"><button class="btn tonal" data-mark="artist">The artist</button></div></label>` : ""}`;
/** Up for trade: copies you put on the list (for_trade, on their own line like signed ones; they stay where they are), and everything
    in a trade binder. The same rule is in the cloud: friend_library in supabase/migrations/20261231050000_friends.sql. */
const inTradeBinder = i => !!i.folder_id && Store.get("folders", i.folder_id)?.kind === "trade";
const isUpTrade = i => !isWant(i) && (!!i.for_trade || inTradeBinder(i));
/** Extra copies go up for trade by themselves, the way you set it on the Extra copies page (V.extras). The settings are one row of the synced "logs" table
    (kind "traderule"), and nothing is written on the cards: which copies are extra is worked out from what you have, here and, for what friends see, in the
    cloud (friend_trade_auto in supabase/migrations/20261231190000_trade_extras.sql). Change the two together.
    all: on for every card, keep: this many stay, per: "card" (all printings together) or "print" (each on its own), min: only copies worth this much,
    go: which copies go first, "cheap" or "pricey", hold: leave what decks that aren't built need, binders: cards in binders can go too,
    cards: { name: { keep } | { never: true } | { prints: { card_id: keep } } } = that card's own number, instead of the one for every card. */
const RULE0 = { all: false, keep: 4, per: "card", min: 0, go: "cheap", hold: true, binders: false, cards: {} };
const tradeRuleRow = () => Store.rows("logs").filter(l => l.kind === "traderule").sort((a, b) => a.updated_at < b.updated_at ? 1 : -1)[0] || null;
const tradeRule = () => { const d = tradeRuleRow()?.data; return { ...RULE0, ...d, cards: { ...d?.cards } }; };
/** Which lines have extra copies, as id -> how many. Copies in decks don't count at all. Copies in binders and signed, altered, misprinted or graded ones count
    as kept and stay off the list. What you put up for trade by hand is the first of the extras. names: only these cards. */
function extraCopies(r, names = null) {
  const out = new Map(); if (!r.all && !Object.keys(r.cards).length) return out;
  const own = n => Object.hasOwn(r.cards, n) ? r.cards[n] : null, by = new Map(), kinds = new Map(folders().map(f => [f.id, f.kind]));
  for (const i of names ? names.flatMap(n => Store.byName(n)) : Store.data.items.values()) {
    if (i.deleted || !(i.qty > 0) || (!r.all && !own(i.name))) continue; const kind = kinds.get(i.folder_id); if (["wishlist", "list", "deckbox"].includes(kind)) continue;
    const o = own(i.name), print = o ? !!o.prints : r.per === "print", keep = o ? (o.prints ? o.prints[i.card_id] : o.keep) : isBasic(i) || isToken(i) ? null : r.keep, hand = !!i.for_trade || kind === "trade";
    (by.get(i.name) || by.set(i.name, []).get(i.name)).push({ i, hand, print: print ? i.card_id || "" : "", keep: typeof keep === "number" ? keep : null, own: !!o, can: !hand && !isSpecial(i) && (kind !== "binder" || r.binders) });
  }
  const need = new Map(); if (r.hold) { const open = new Set(Store.rows("decks").filter(d => !d.built).map(d => d.id)); for (const c of Store.rows("deck_cards")) if (open.has(c.deck_id) && c.board !== "maybe") need.set(c.name, (need.get(c.name) || 0) + c.qty - proxOf(c)); }
  const sum = xs => xs.reduce((t, x) => t + x.i.qty, 0), p = x => +x.i.price || 0;
  for (const [name, xs] of by) {
    xs.sort((a, b) => (r.go === "pricey" ? p(b) - p(a) : p(a) - p(b)) || (a.i.id < b.i.id ? -1 : 1));
    let left = sum(xs) - sum(xs.filter(x => x.hand)) - (need.get(name) || 0); const groups = new Map();
    for (const x of xs) if (x.keep != null) (groups.get(x.print) || groups.set(x.print, []).get(x.print)).push(x);
    for (const g of groups.values()) { let n = sum(g) - sum(g.filter(x => x.hand)) - g[0].keep; for (const x of g) { x.n = x.can ? Math.max(0, Math.min(n, x.i.qty)) : 0; n -= x.n; } }
    for (const x of xs) if (x.n > 0) { const n = Math.max(0, Math.min(x.n, left)); left -= n; if (n && (x.own || p(x) >= r.min)) out.set(x.i.id, n); }
  }
  return out;
}
let AT = { ver: -1, m: null };
const autoTrade = () => { if (AT.ver !== Store.ver) AT = { ver: Store.ver, m: extraCopies(tradeRule()) }; return AT.m; };
/** How many copies of a line are up for trade, by hand or as extras. */
const tradeN = i => isUpTrade(i) ? i.qty : autoTrade().get(i.id) || 0;
const tradeHtml = st => st.folder_id && isWant(st) ? "" : `<div class="chips center" style="margin-top:10px">${inTradeBinder(st) ? `<span class="muted small">${icon("swap", "s")} Up for trade, because it's in a trade binder</span>` : `<button class="chip ${st.for_trade ? "on" : ""}" data-uptrade="1" title="${st.for_trade ? "Take it off your Up for trade list" : "Put it on your Up for trade list. It stays where it is."}">${icon("swap", "s")} Up for trade</button>`}</div>${!isUpTrade(st) && st.id && autoTrade().get(st.id) ? `<div class="muted small" style="text-align:center;margin-top:6px">${autoTrade().get(st.id)} of these ${autoTrade().get(st.id) === 1 ? "is" : "are"} on your trade list as extra copies</div>` : ""}`;
/** Reads the "signed by" box back before the sheet is redrawn or saved. */
function marksRead(st) { const e = $("#mk_by"); if (e) st.signed_by = e.value.trim(); }
/** A tap on one of those chips. "The artist" looks up who drew this printing (only their name goes in the box). */
async function marksTap(k, st, cardId) {
  marksRead(st);
  if (k !== "artist") { st[k] = !st[k]; return; }
  const name = await artistOf(cardId);
  st.signed_by = name ? `${name} (artist)` : "The artist";
  const e = $("#mk_by"); if (e) e.value = st.signed_by;
}
const ARTISTS = new Map();
async function artistOf(cardId) {
  if (ARTISTS.has(cardId)) return ARTISTS.get(cardId);
  try { const r = await fetch(`${SCRY}/cards/${encodeURIComponent(cardId)}`); if (!r.ok) return ""; const a = (await r.json()).artist || ""; ARTISTS.set(cardId, a); return a; } catch { return ""; }
}
/** Adds copies to the line they belong to, or to a new one. Copies you got on another day or another way keep their own line, and so
    do copies with another price (when got says what they cost), language, note, tags or price alert than the line has. */
function addCopies(c, { pocket = null, qty = 1, finish = "nonfoil", condition = "Near Mint", folder_id = null, source = PHONE ? "phone" : "web", tags = [], marks = {}, acquired_at = null, got = {}, lang = "", note = "", alert_price = null, for_trade = false, wish = true } = {}) {
  const got_ = line => { if (wish) window.wishGot?.({ ...line, finish }, qty); return line; };       // a card you wanted goes off the wishlist (wish_got.js)
  if (typeof WebCat !== "undefined") WebCat.today(c);
  const same = Store.byName(c.name).find(i => i.card_id === c.id && i.finish === finish && i.condition === condition && (i.folder_id || null) === (folder_id || null) && (i.acquired_at || null) === acquired_at && (i.acquired_how || null) === (got.acquired_how || null) && (i.acquired_ref || null) === (got.acquired_ref || null) && sameMarks(i, marks) && !!i.for_trade === !!for_trade
    && (!("purchase_price" in got) || (i.purchase_price ?? null) === (got.purchase_price ?? null)) && (!lang || (i.lang || "en") === lang) && (!note || (i.note || "") === note)
    && (!tags.length || tags.join() === (i.tags || []).join()) && (alert_price == null || i.alert_price === alert_price) && (!pocket || i.pocket === pocket));
  if (same) return got_(Store.save("items", { ...same, qty: same.qty + qty }));
  return got_(Store.save("items", itemFromCard(c, { qty, finish, condition, folder_id, source, tags, ...(acquired_at ? { acquired_at } : {}), ...got, ...(lang ? { lang } : {}), ...(note ? { note } : {}), ...(alert_price != null ? { alert_price } : {}), ...(pocket ? { pocket } : {}), ...(for_trade ? { for_trade } : {}), ...marksOf(marks), ...(marks.grade ? { grade: marks.grade, price: linePrice({ finish, lang: lang || c.lang, grade: marks.grade }, c) ?? null } : {}) })));
}
// ---- one copy at a time: changing a card never changes the other copies on its line
/** The binder pocket (from 0) a line was put in. It only counts in the binder it was picked for. */
const pkVal = (folder, s) => `${folder}:${s}`;
const pkSlot = i => { const [f, s] = String(i.pocket || "").split(":"); return f && f === i.folder_id && s !== "" && +s >= 0 ? +s : null; };
/** Two lines that are the same in every way, so their copies can share one. */
function itemTwin(a, b) {
  const v = (x, k) => x[k] ?? "";
  return ["card_id", "finish", "condition", "folder_id", "prev_folder_id", "acquired_at", "acquired_how", "acquired_ref", "acquired_value", "purchase_price", "alert_price", "note"].every(k => String(v(a, k)) === String(v(b, k)))
    && (a.lang || "en") === (b.lang || "en") && (a.tags || []).join() === (b.tags || []).join() && pkSlot(a) === pkSlot(b) && !!a.for_trade === !!b.for_trade && sameMarks(a, b);
}
/** Change n copies of a collection line; the rest stay as they are. Copies that end up the same share a line.
    Returns the line the changed copies are on. */
function itemSet(row, to, n = row.qty) {
  const next = { ...row, ...to }, whole = n >= row.qty; if (n <= 0 || (!whole && itemTwin(row, next))) return row;
  const twin = Store.byName(next.name).find(x => x.id !== row.id && itemTwin(x, next));
  if (whole && !twin) return Store.save("items", { ...next, qty: row.qty });
  if (whole) Store.remove("items", row.id); else Store.save("items", { ...row, qty: row.qty - n });
  if (twin) return Store.save("items", { ...twin, qty: twin.qty + n });
  const { id, updated_at, _dirty, restored_at, ...rest } = next; return Store.save("items", { ...rest, qty: n });
}
/** Say what changed on one copy, and offer to do the same to the others. again(line) does it to the rest of the line. */
function oneDone(table, row, said, again) {
  const left = row.qty > 1 && Store.get(table, row.id); if (!left) return toast(said);
  toastAct(`${said} (1 of ${row.qty} copies)`, left.qty === 1 ? "Do the other one too" : `Do the other ${left.qty} too`, () => { const now = Store.get(table, row.id); if (now) again(now); });
}
/** Change one copy of a collection line. after: redraws once the rest follow. */
function itemOne(row, to, said, after = () => redrawBehind()) { const line = itemSet(row, to, 1); oneDone("items", row, said, now => { itemSet(now, to); after(); }); return line; }
/** The same for a list in memory (scans, a trade): one copy of list[j] gets an entry of its own. Returns its index. */
function splitOne(list, j) { const x = list[j]; if (!(x.qty > 1)) return j; x.qty--; list.splice(j + 1, 0, { ...x, qty: 1 }); return j + 1; }
/** How you got a card (acquired_how). A trade or an opened pack or box also has its row in the logs (acquired_ref). */
const HOWS = [["bought", "Bought"], ["traded", "Traded"], ["opened", "Opened"], ["gift", "Gift"]];
/** Where a copy starts in the value history. Bought and traded: the price then. Opened: its market price that day, not its share
    of the box. A gift: $0, it cost nothing. */
const gotWorth = i => i.acquired_how === "gift" ? 0 : i.acquired_how === "opened" ? i.acquired_value ?? i.price ?? 0 : i.purchase_price ?? i.price ?? 0;
/** The day you got a card, kept as YYYY-MM-DD with no time zone. Reads 2025-12-22, 12/22/2025 and 12/22/25; null if it's not a date. */
function dayRead(v) {
  const s = String(v ?? "").trim(); let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/), y, mo, d;
  if (m) [, y, mo, d] = m; else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/))) { [, mo, d, y] = m; if (y.length === 2) y = "20" + y; } else return null;
  const t = new Date(Date.UTC(+y, +mo - 1, +d)), iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  return !isNaN(t) && t.toISOString().slice(0, 10) === iso ? iso : null;
}
const dayText = d => new Date(d + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
function wishFolder() { return folders("wishlist")[0]?.id || Store.save("folders", { name: "Wishlist", kind: "wishlist" }).id; }

// ------------------------------------------------------------------------------------------------ the card form: one screen to add a card and to edit one
/* st holds what's filled in, named like a collection line (qty, finish, condition, folder_id, tags, lang, purchase_price,
   acquired_how, acquired_at, note, alert_price, signed…). addSheet (below) and editItem (views_library.js) both draw it with
   cardForm, read it back with cardFormRead and share its taps, so a field added here is on both. */
const dollars = v => { const n = parseFloat(String(v ?? "").replace(/[$,\s]/g, "")); return isNaN(n) ? null : n; };
const paidLabel = st => ({ traded: "Worth when I traded (each)", opened: "Its share of the price (each)" }[st.acquired_how] || "Paid (each)");
const paidShown = st => st.purchase_price == null ? "" : (+st.purchase_price).toFixed(2);                  // a share of a box can have more decimals: kept unless you type another
const formFinishes = (c, now) => FINISHES.filter(([k]) => !c?.finishes?.length || c.finishes.includes(k) || k === now);
const marketLine = c => c ? `Market ${money(c.prices?.usd)} · <span class="warn">Foil ${money(c.prices?.usd_foil)}</span>${c.prices?.usd_etched != null ? ` · Etched ${money(c.prices.usd_etched)}` : ""} · €${c.prices?.eur != null ? Number(c.prices.eur).toFixed(2) : "–"}` : "";
/** o: id, name, set, setName, number, img = the card; c = its looked-up data, if there; price; top (tabs), own, page (link to the
    card page); dest "collection" | "wishlist" | "deck" | "line" (a card in a deck) | "" (only which copy, for scans, trades and
    boxes); cond; folders; info: more about this copy; acts [[key, icon, label]]: what else you can do with it; buttons;
    count: how many of each kind there are (cfView). */
function cardForm(st, o) {
  const mine = o.dest === "collection", wish = o.dest === "wishlist", fins = formFinishes(o.c, st.finish);
  return `${o.top || ""}<div class="row" style="gap:16px;align-items:flex-start"><div class="gc" style="width:120px;flex:none" ${o.page ? `data-a="card" title="See the card big, with every version, rulings and prices"` : ""}><div class="img" style="background-image:url('${esc(o.img)}')"></div></div>
      <div class="grow" style="min-width:0"><div style="font-size:20px;font-weight:600">${esc(o.name)}</div>
        <button class="drop-btn" style="max-width:100%;height:42px;font-size:15px;padding:0 12px;margin:6px 0 8px" data-a="print" title="Choose a different printing">${setIcon(o.set)}<span style="overflow:hidden;text-overflow:ellipsis">${esc(o.setName || o.set)}</span><span class="ps" style="flex:none">#${esc(o.number)}</span><span class="caret"></span></button>
        <div id="ei_pr" style="font-size:22px">${o.cond && isEst(st.grade) ? "~" : ""}${money(o.price)}</div>${o.cond && st.grade ? `${gradeWorth(st.grade) != null ? `<div id="ei_raw" style="font-size:15px">Ungraded: ${money(o.raw)}</div>` : ""}<div class="muted small">${esc(gradeNote(st.grade))}</div>` : o.cond && isPlayed(st) ? `<div class="muted small">${esc(condNote(o.id, st.finish, st.condition, st.lang))}</div>` : ""}
        <div class="muted small" id="ei_mk" style="margin-top:2px">${marketLine(o.c)}</div>${o.own ? `<div style="margin-top:6px">${o.own}</div>` : ""}${o.info || ""}
        ${o.page ? `<button class="btn text" style="padding:0;margin-top:4px" data-a="card">Card page ›</button>` : ""}</div></div>
    ${o.acts?.length ? `<div class="cfacts">${o.acts.map(([k, ic, l, tip]) => `<button class="chip" data-a="${k}" ${tip ? `title="${esc(tip)}"` : ""}>${icon(ic, "s")} ${l}</button>`).join("")}</div>` : ""}
    ${cfCountHtml(st, o, fins, mine && !!st.grade)}
    ${o.copies > 1 && !(mine && st.grade) ? `<div class="seg copies"><button class="${o.all ? "" : "on"}" data-copies="1">Change just 1 copy</button><button class="${o.all ? "on" : ""}" data-copies="all">Change all ${o.copies}</button></div>` : ""}${o.say ? `<div class="muted small" style="text-align:center;margin-top:12px">${o.say}</div>` : ""}
    ${o.cond && !(mine && st.grade) ? `<div class="row center" style="margin-top:14px"><div class="seg">${CONDITIONS.map(x => `<button class="${st.condition === x ? "on" : ""}" data-cond="${x}" title="${x}">${COND_SHORT[x]}</button>`).join("")}</div></div>` : ""}
    ${mine ? marksHtml(st) + tradeHtml(st) + gradeHtml(st) : ""}
    ${o.dest === "line" ? cfProxHtml(st) : ""}${o.dest === "line" ? `<div class="f" style="margin:16px 0 14px"><span>Part of the deck</span><div class="chips" style="margin-top:6px">${o.boards.map(([k, l]) => `<button class="chip ${st.board === k ? "on" : ""}" data-board="${k}">${l}</button>`).join("")}</div></div>
      <label class="f"><span>Tags (comma separated)</span><input id="ei_t" value="${esc((st.tags || []).join(", "))}"></label>` : ""}
    ${o.dest === "deck" ? `<label class="f" style="margin-top:14px"><span>Deck</span><select id="ei_d" onchange="$('#sheet')?._moved?.()">${o.decks.map(d => `<option value="${d.id}" ${st.deck === d.id ? "selected" : ""}>${esc(d.name)}</option>`).join("")}<option value="new" ${st.deck === "new" ? "selected" : ""}>＋ New deck…</option></select></label>` : ""}
    ${mine || wish ? `<label class="f" style="margin-top:14px"><span>${o.folderLabel}</span><select id="ei_f" onchange="cfPocket(this.value)"><option value="">${o.noFolder}</option>${o.folders.map(f => `<option value="${f.id}" ${st.folder_id === f.id ? "selected" : ""}>${esc(f.name)}${wish && !o.edit ? "" : ` · ${KIND_LABEL[f.kind]}`}</option>`).join("")}<option value="new" ${st.folder_id === "new" ? "selected" : ""}>＋ New…</option></select></label>${cfPocketHtml(st)}` : ""}
    ${mine ? `<div class="f" style="margin:4px 0 14px"><span>How I got it</span><div class="chips" style="margin-top:6px">${HOWS.map(([k, l]) => `<button class="chip ${st.acquired_how === k ? "on" : ""}" data-how="${k}">${l}</button>`).join("")}</div></div>
      <div class="row" style="gap:10px;align-items:stretch">${st.acquired_how === "gift" ? "" : `<label class="f grow" style="flex-basis:0;min-width:0"><span>${paidLabel(st)}</span><input id="ei_pp" inputmode="decimal" value="${paidShown(st)}"></label>`}<label class="f grow" style="flex-basis:0;min-width:0"><span>Date I got it</span><input id="ei_got" type="date" style="color-scheme:dark" value="${esc(st.acquired_at || "")}"></label></div>` : ""}
    ${wish ? `<label class="f"><span>🔔 Alert me when it drops to (each)</span><input id="ei_al" inputmode="decimal" placeholder="e.g. ${o.price ? (Math.floor(o.price * 0.8 * 100) / 100).toFixed(2) : "5.00"}" value="${st.alert_price ?? ""}"></label>` : ""}
    ${mine || wish ? `<div class="row" style="gap:10px"><label class="f" style="flex:2;min-width:0"><span>Tags (comma separated)</span><input id="ei_t" value="${esc((st.tags || []).join(", "))}"></label><label class="f" style="flex:1;min-width:0"><span>Language</span><input id="ei_l" value="${esc(st.lang || "en")}"></label></div>
      <label class="f"><span>Note</span><input id="ei_n" value="${esc(st.note || "")}"></label>` : ""}
    ${o.foot ? `<div class="muted small">${o.foot}</div>` : ""}
    <div class="row cfbtns">${o.buttons}</div>`;
}
/** The finishes with how many there are of each, then - and + for the one that's picked. Picking a finish only shows those copies:
    nothing you have turns into it. */
function cfCountHtml(st, o, fins, slab) {
  const v = o.count, n = v.num(st.finish);
  return `<div class="row center" style="margin-top:16px"><div class="seg fins">${fins.map(([k, l]) => `<button class="${st.finish === k ? "on" : ""}" data-fin="${k}" title="Show the ${ownFinName(k)} copies of this printing">${l} <b>${v.num(k)}</b></button>`).join("")}</div></div>
    ${slab ? `<div class="muted small" style="text-align:center;margin:14px 0">1 graded copy, on its own line</div>` : `<div class="row center" style="margin:10px 0 2px"><button class="ib" data-q="-1" title="One less" ${v.least >= n ? "disabled" : ""}>${icon("remove")}</button><span class="cfn">${n}</span><button class="ib" data-q="1" title="One more">${icon("add")}</button></div>`}
    ${v.note ? `<div class="small cfnote ${v.warn ? "warn" : "muted"}">${v.note}</div>` : ""}
    ${v.swap ? `<div class="chips center" style="margin-top:8px"><button class="chip" data-swap="1" title="For a copy that was entered wrong: it keeps its price, date and notes">${icon("swap", "s")} ${v.swap}</button></div>` : ""}
    ${v.lines.length ? `<div class="chips center" style="margin-top:10px">${v.lines.map(([k, l, on]) => `<button class="chip ${on ? "on" : ""}" data-go="${k}">${l}</button>`).join("")}</div>` : ""}
    ${v.also.length ? `<div class="chips center" style="margin-top:10px"><span class="muted small" style="align-self:center">Also ${v.where || "here"}:</span>${v.also.map(([k, l]) => `<button class="chip" data-go="${k}">${l}</button>`).join("")}</div>` : ""}`;
}
/** Page and pocket, for a binder with pages. Empty = the binder decides. */
function cfPocketHtml(st) {
  const per = Store.get("folders", st.folder_id)?.pockets || 0, s = per ? pkSlot(st) : null;
  return `<div id="ei_pkt" class="row" style="gap:10px;margin-bottom:4px" ${per ? "" : "hidden"}><label class="f grow" style="flex-basis:0;min-width:0"><span>Binder page</span><input id="ei_pg" inputmode="numeric" placeholder="Automatic" value="${s == null ? "" : Math.floor(s / per) + 1}"></label>
    <label class="f grow" style="flex-basis:0;min-width:0"><span>Pocket <small class="muted">(1 = top left)</small></span><input id="ei_pk" inputmode="numeric" placeholder="Automatic" value="${s == null ? "" : s % per + 1}"></label></div>`;
}
function cfPocket(folder) { const r = $("#ei_pkt"); if (!r) return; r.hidden = !Store.get("folders", folder)?.pockets; $("#ei_pg").value = $("#ei_pk").value = ""; $("#sheet")?._moved?.(); }
/** The page and pocket typed in, as items.pocket. A page alone means its first pocket. */
function cfPocketRead(st) {
  const pg = $("#ei_pg"), pk = $("#ei_pk"); if (!pg || !pk) return;
  const per = Store.get("folders", st.folder_id)?.pockets || 0, p = parseInt(pg.value, 10), k = parseInt(pk.value, 10);
  st.pocket = per && (p > 0 || k > 0) ? pkVal(st.folder_id, ((p > 0 ? p : 1) - 1) * per + Math.min(per, k > 0 ? k : 1) - 1) : null;
}
/** Reads the boxes back into st, before the form is redrawn or saved. A box that isn't on screen leaves its value alone. */
/** A card in a deck: is it a proxy? With several copies, how many of them are. */
function cfProxHtml(st) {
  if (st.board === "maybe" || !st.qty) return "";
  const n = Math.min(st.proxies || 0, st.qty), why = `<div class="muted small" style="margin-top:6px">${n ? "It counts as in the deck, but isn't in your collection." : "A printed copy is in the deck instead of the real card."}</div>`;
  return `<div class="f" style="margin:16px 0 14px"><span>Proxy</span>${st.qty < 2 ? `<div class="chips" style="margin-top:6px"><button class="chip ${n ? "on" : ""}" data-prox="${n ? -1 : 1}" aria-pressed="${!!n}" title="${n ? "It's the real card" : "Mark it as a proxy"}">${icon("copy", "s")} This is a proxy</button></div>`
    : `<div class="row" style="gap:8px;margin-top:6px"><button class="ib" data-prox="-1" title="One proxy less" ${n ? "" : "disabled"}>${icon("remove")}</button><b style="min-width:20px;text-align:center">${n}</b><button class="ib" data-prox="1" title="One proxy more" ${n < st.qty ? "" : "disabled"}>${icon("add")}</button><span class="muted">of ${st.qty} are proxies</span></div>`}${why}</div>`;
}
function cardFormRead(st) {
  marksRead(st); gradeRead(st); const val = (id, f) => { const e = $("#" + id); if (e) f(e.value); };
  val("ei_f", v => st.folder_id = v || null); cfPocketRead(st); val("ei_d", v => st.deck = v);
  val("ei_t", v => st.tags = v.split(",").map(x => x.trim()).filter(Boolean)); val("ei_n", v => st.note = v); val("ei_l", v => st.lang = (v.trim() || "en").toLowerCase());
  val("ei_pp", v => { if (v.trim() !== paidShown(st)) st.purchase_price = dollars(v); }); val("ei_got", v => st.acquired_at = dayRead(v)); val("ei_al", v => st.alert_price = dollars(v));
}
// ---- the count is about the printing and finish on screen, so each kind of copy has a draft of its own
/* The form works on a list of drafts, one for each line in this spot (a pocket, a box, a deck…) and one for each kind you add.
   { row: the line it's for, or null; st: what's filled in, st.qty = how many there will be; from: [{ e, n }] copies switched to
   this kind from another draft; out: copies switched away from it; src: the draft you came from; all; seen: st when it opened }. */
const cfDraft = (row, st) => ({ row, st, from: [], out: 0, src: null, all: !(row?.qty > 1), seen: null });
const cfKey = st => `${st.card_id}|${st.finish}`;
const cfNum = (es, key) => es.reduce((t, e) => t + (cfKey(e.st) === key ? e.st.qty : 0), 0);
/** Copies of its line that are still this kind. */
const cfBase = e => (e.row?.qty || 0) - e.out;
/** Show another kind of copy. to: { card_id, finish… }. fresh(to): the draft for a kind there is none of, at 0. */
function cfGo(es, cur, to, fresh) {
  const key = cfKey({ ...cur.st, ...to }); if (key === cfKey(cur.st)) return cur;
  const src = cfBase(cur) > 0 && cur.st.qty > 0 ? cur : cur.src, blank = !cur.row && !cur.from.length && !cur.st.qty;
  let hit = es.filter(e => cfKey(e.st) === key).sort((a, b) => (b.st.qty > 0) - (a.st.qty > 0))[0];
  if (!hit) { hit = cfDraft(null, { ...fresh(to), ...(blank ? cfTyped(cur.st) : {}) }); es.push(hit); }      // what you filled in before picking stays
  if (blank) es.splice(es.indexOf(cur), 1);
  if (hit !== src) hit.src = src; return hit;
}
const cfTyped = ({ card_id, finish, c, name, set_code, set_name, number, rarity, type_line, mana_value, colors, lang, price, pocket, pocket_pos, qty, id, ...rest }) => rest;
/** − and +. Down past a copy you just switched gives it back. Returns the draft to show. */
function cfStep(es, e, q) {
  if (q > 0) { e.st.qty++; return e; }
  if (!e.st.qty) { const o = es.find(x => x !== e && cfKey(x.st) === cfKey(e.st) && x.st.qty > 0); if (!o) return e; e = o; }
  const sw = e.from.at(-1); if (sw && e.st.qty <= e.from.reduce((t, x) => t + x.n, 0)) { sw.e.out--; sw.e.st.qty++; if (!--sw.n) e.from.pop(); }
  e.st.qty--; return e;
}
const cfCanSwap = e => !e.row && (e.from.length || !e.st.qty) && !!e.src && cfBase(e.src) > 0 && e.src.st.qty > 0;
/** One copy you have becomes the kind on screen, with everything you filled in about it. own: the fields that say which kind. */
function cfSwap(e, own) {
  const s = e.src; if (!e.from.length) { const { id, updated_at, _dirty, restored_at, ...rest } = s.st; e.st = { ...rest, ...Object.fromEntries(own.map(k => [k, e.st[k]])), qty: 0 }; e.seen = null; }
  const f = e.from.find(x => x.e === s); if (f) f.n++; else e.from.push({ e: s, n: 1 }); s.out++; s.st.qty--; e.st.qty++;
}
/** What the form shows about the counts. where: "in this pocket"; have(finish): copies there that aren't drafts (when adding). */
function cfView(es, e, { where = "", label = () => "", print = st => "#" + st.number, have = () => 0, gone = "out of your collection" } = {}) {
  const st = e.st, key = cfKey(st), num = f => have(f) + cfNum(es, `${st.card_id}|${f}`), n = num(st.finish), fin = f => FINISHES.find(x => x[0] === f)?.[1] || f, less = cfBase(e) - st.qty;
  const mine = es.filter(x => cfKey(x.st) === key && (x.row || x.st.qty)), other = new Map(); es.forEach((x, k) => { if (x.st.card_id !== st.card_id && (x.st.qty || cfBase(x) > 0) && !other.has(cfKey(x.st))) other.set(cfKey(x.st), k); });
  const src = e.src?.st, diff = src && src.card_id !== st.card_id;
  return { num, where, least: have(st.finish), warn: e.row && less > 0,
    note: e.row && less > 0 ? `Save takes ${less > 1 ? `${less} copies` : "1 copy"} ${gone}.` : e.from.length ? `Switched from ${diff ? esc(print(src)) + " " : ""}${ownFinName(src.finish)}. Tap − to switch back.` : !n ? `${where ? `None ${where}. ` : ""}Tap + to add one.` : "",
    swap: cfCanSwap(e) ? `Change ${src.qty > 1 ? "1 of my" : "my"} ${diff ? esc(print(src)) + " " : ""}${ownFinName(src.finish)} cop${src.qty > 1 ? "ies" : "y"} to ${diff ? "this printing" : ownFinName(st.finish)}` : "",
    lines: mine.length > 1 ? mine.slice(0, 12).map(x => [es.indexOf(x), `${x.st.qty}× ${label(x.st)}`, x === e]) : [],
    also: [...other].slice(0, 12).map(([k, j]) => [j, `${esc(print(es[j].st))} ${fin(es[j].st.finish)} <b>${cfNum(es, k)}</b>`]) };
}
/** Raising the count adds copies. What you change then goes on the new ones: the copies you have stay as they are. What you paid
    and when belongs to one copy, so those boxes start empty for the new ones. */
const OWN_COPY = ["purchase_price", "acquired_at", "acquired_how", "acquired_ref", "acquired_value"];
const cfAdding = e => !!e.row && cfBase(e) > 0 && e.st.qty > cfBase(e);
function cfCount(e, was) { const now = cfAdding(e), { st, row: i } = e; if (i && now !== was) for (const k of OWN_COPY) { if (now && (st[k] ?? null) === (i[k] ?? null)) st[k] = null; else if (!now && st[k] == null) st[k] = i[k]; } }
const cfAddSay = e => { const have = cfBase(e), n = e.st.qty - have; return cfAdding(e) ? `Adding ${n} more. What you change below goes on the new ${n > 1 ? "copies" : "copy"} only; the ${have > 1 ? `${have} you have stay` : "one you have stays"} the same.` : ""; };
/** The taps every screen shares: condition, marks, how you got it. (− + and the finish: cfStep, cfGo.) True when it was one of them. */
async function cardFormTap(t, st, cardId) {
  const { cond, how, mark, board, grade, gco, uptrade } = t.dataset; if (!cond && !how && !mark && !board && !grade && !gco && !uptrade) return false;
  cardFormRead(st);
  if (uptrade) st.for_trade = !st.for_trade; else if (grade || gco) { gradeTap(t, st); if (st.grade && !st.qty) st.qty = 1; } else if (cond) st.condition = cond; else if (board) st.board = board; else if (how) st.acquired_how = st.acquired_how === how ? null : how;
  else { await marksTap(mark, st, cardId); if ($("#mk_by")) cardFormRead(st); }
  return true;
}
/** Another sheet (printings, a new binder's name) took this one's place: put it back as it was. */
function sheetAgain(d) { closeSheet(); document.body.appendChild(d); }
/** Editing one card of a list: which one it is, and the arrows to the one before and after (also the arrow keys). */
function cardFormNav(ids, id) {
  const k = ids.indexOf(id); if (ids.length < 2 || k < 0) return "";
  const b = (d, tip) => `<button class="ib ${d < 0 ? "prev" : ""}" data-step="${ids[k + d] || ""}" title="${tip}" ${ids[k + d] ? "" : "disabled"}>${icon("chev")}</button>`;
  return `<div class="row center cfnav">${b(-1, "Previous card (←)")}<span class="muted">${k + 1} of ${ids.length}</span>${b(1, "Next card (→)")}</div>`;
}
document.addEventListener("keydown", e => {
  if (!["ArrowLeft", "ArrowRight"].includes(e.key) || e.target.closest?.("input,textarea,select") || e.ctrlKey || e.metaKey || e.altKey) return;
  const b = $(e.key === "ArrowLeft" ? "#sheet .cfnav .prev" : "#sheet .cfnav .ib:not(.prev)"); if (b && !b.disabled) { e.preventDefault(); b.click(); }
});
/** Going somewhere else from the edit screen: asks about changes that aren't saved. save() is false when it was cancelled. */
async function cardFormLeave(changed, save, again, then) {
  if (changed) {
    const v = await pick("Save your changes?", [["save", "Save them", icon("check")], ["no", "Don't save", icon("close")]], "", { back: true });
    if (!v) return again(); if (v === "save" && await save() === false) return;
  }
  closeSheet(); then();
}
/** "＋ New…" in the binder list: asks its name and makes it. False when cancelled. */
async function cardFormFolder(st, wish) {
  if (st.folder_id !== "new") return true;
  const n = await ask(wish ? "New wishlist name" : "New binder name"); if (!n) return false;
  st.folder_id = Store.save("folders", { name: n, kind: wish ? "wishlist" : "binder" }).id; return true;
}

/** Add a card: its printing, finish, quantity, and where it goes: the collection (with how you got it, what you paid…), a
    wishlist, or a deck. The count starts at what's there already (0 when it's not): nothing is added until you tap +.
    preset.done(c, st) replaces the default add, once for each kind. preset.back: opened from a card search; back returns
    there, and so does adding. preset.added(item): a line was added. preset.rows: [{ c, qty, finish, x }], the first one on
    screen: these are edited, and preset.save(drafts) saves them (a scan that was read wrong). */
function addSheet(c, preset = {}) {
  const okFin = (c, f) => f && (!c.finishes?.length || c.finishes.includes(f)) ? f : quickFinish(c), edit = !!preset.rows;
  const blank = (c, finish) => ({ c, card_id: c.id, number: c.number, set_code: c.setCode, qty: 0, finish: okFin(c, finish), condition: preset.condition || "Near Mint", dest: preset.dest || "collection", folder_id: preset.folder || null, deck: preset.deck || "",
    pocket: preset.folder && preset.pocket != null ? pkVal(preset.folder, preset.pocket) : null,
    grade: null, tags: [], lang: c.lang || "en", purchase_price: null, acquired_how: null, acquired_at: null, note: "", alert_price: null, for_trade: !!preset.for_trade });
  const es = edit ? preset.rows.map(r => cfDraft(r, { ...blank(r.c, r.finish), qty: r.qty })) : [cfDraft(null, { ...blank(c, preset.finish), grade: preset.grade || null, qty: preset.grade ? 1 : 0 })];
  let e = es[0], st = e.st, prints = null; Cards.printings(c).then(p => { prints = p; }).catch(() => {});
  const SHARED = ["dest", "folder_id", "deck", "pocket"], put = n => { if (n !== e) for (const k of SHARED) n.st[k] = st[k]; e = n; st = n.st; };
  const show = to => put(cfGo(es, e, to, t => { const n = { ...st, ...blank(t.c || st.c, t.finish || st.finish), ...Object.fromEntries([...SHARED, "condition", "tags", "acquired_how", "acquired_at"].map(k => [k, st[k]])) }; return n; }));
  /** Copies already where this one is going. */
  const spot = () => { if (preset.noDest) return { rows: [], where: "" };
    if (st.dest === "deck") { const d = Store.get("decks", st.deck); return { rows: d ? deckCards(d.id).filter(r => r.board === "main" && r.card_id === st.card_id).map(r => ({ qty: r.qty, finish: rowFin(r, st.c) })) : [], where: d ? "in this deck" : "" }; }
    const wish = st.dest === "wishlist", f = Store.get("folders", st.folder_id || (wish && folders("wishlist")[0]?.id)), s = f?.pockets ? pkSlot({ ...st, folder_id: f.id }) : null, only = s != null && new Set(pkLines(f, s).map(i => i.id));
    return { rows: wish && !f ? [] : Store.byName(st.c.name).filter(i => i.card_id === st.card_id && (i.folder_id || null) === (f?.id || null) && (!only || only.has(i.id))), where: only ? "in this pocket" : f ? `in ${esc(f.name)}` : "" }; };
  const total = () => es.reduce((t, x) => t + (st.dest === "collection" && !preset.noDest && x.st.grade ? 1 : x.st.qty), 0);
  const body = () => { const c = st.c, wish = st.dest === "wishlist", cond = preset.noDest ? !!preset.condition : st.dest !== "deck", at = spot(), n = total();
    return cardForm(st, { id: c.id, name: c.name, set: c.setCode, setName: c.setName, number: c.number, img: c.image, c, raw: copyPrice(c, st.finish, "Near Mint", st.lang), price: cond ? linePrice(st.dest === "collection" ? st : { ...st, grade: null }, c) : Cards.price(c, st.finish), cond,
      count: cfView(es, e, { where: at.where, have: f => at.rows.reduce((t, r) => t + (r.finish === f ? r.qty : 0), 0), print: x => `${x.set_code} #${x.number}`, gone: "off the list" }),
      say: preset.say, own: ownMark(c, st.finish), page: !preset.noDest && !preset.back && route.v !== "card", dest: preset.noDest ? "" : st.dest,
      folders: folders().filter(f => f.kind !== "deckfolder" && (f.kind === "wishlist") === wish), folderLabel: wish ? "Wishlist" : "Binder or box", noFolder: wish ? "Wishlist" : "None (just the collection)",
      decks: Store.rows("decks").sort((a, b) => a.name.localeCompare(b.name)),
      top: `${preset.back ? `<div class="shead" style="margin:-14px -18px 14px">${backBtn()}${esc(c.name)}</div>` : ""}${preset.top || ""}${preset.noDest ? "" : `<div class="tabbar" style="margin:-6px -18px 14px">${[["collection", "Collection"], ["wishlist", "Wishlist"], ["deck", "Deck"]].map(([k, l]) => `<button class="${st.dest === k ? "on" : ""}" data-dest="${k}">${l}</button>`).join("")}</div>`}`,
      buttons: `<span class="grow"></span><button class="btn text" data-a="x">Cancel</button><button class="btn primary" data-a="add" style="min-width:130px" ${edit || n ? "" : `disabled title="Tap + first"`}>${edit ? "" : icon("add")} ${preset.addLabel || "Add"}${!edit && n > 1 ? ` ${n}` : ""}</button>` }); };
  const d = sheet(body(), async ev => {
    const t = ev.target.closest("button,[data-a]"); if (!t) return;
    const a = t.dataset.a, again = () => { sheetAgain(d); draw(); };
    if (t.dataset.q || t.dataset.fin || t.dataset.go || t.dataset.swap) { cardFormRead(st);
      if (t.dataset.q) put(cfStep(es, e, +t.dataset.q)); else if (t.dataset.fin) show({ finish: t.dataset.fin }); else if (t.dataset.go) put(es[+t.dataset.go]); else { cfSwap(e, ["c", "card_id", "number", "set_code", "finish", "lang"]); st = e.st; } return draw(); }
    if (await cardFormTap(t, st, st.c.id)) { if (document.body.contains(d)) draw(); return; }
    if (t.dataset.dest) { cardFormRead(st); st.dest = t.dataset.dest; st.folder_id = null; return draw(); }
    if (a === "x") return sheetBack();
    if (a === "card") { closeSheet(); return go("card", st.c.id); }
    if (a === "other") return preset.other?.();
    if (a === "print") {
      cardFormRead(st); const ps = prints || await Cards.printings(st.c).catch(() => []); if (!document.body.contains(d)) return;
      const v = await pickPrinting(ps, st.c.id, undefined, { dock: preset.dock }), n = v && ps.find(x => x.id === v);
      if (n) show({ c: n, card_id: n.id, finish: okFin(n, st.finish) });
      return again();
    }
    if (a !== "add" || (!edit && !total())) return;
    cardFormRead(st);
    if (edit) { closeSheet(); e.seen = "saved"; preset.save(es); return preset.back?.(); }
    const adds = es.filter(x => x.st.qty > 0).map(x => { for (const k of SHARED) x.st[k] = st[k]; return x.st; });
    if (preset.done) { closeSheet(); for (const x of adds) preset.done(x.c, x); return preset.back?.(); }
    if (st.dest === "deck") {
      let id = st.deck;
      if (id === "new" || !id) { const n = await ask("New deck name"); if (!n) return again(); id = Store.save("decks", { name: n, format: "commander" }).id; }
      closeSheet(); for (const x of adds) deckAdd(id, x.c, x.qty, "main", x.finish); toast(`Added to ${Store.get("decks", id).name}`);
    } else {
      const wish = st.dest === "wishlist"; if (!await cardFormFolder(st, wish)) return again();
      closeSheet(); const fid = st.folder_id || (wish ? wishFolder() : null); let line;
      for (const x of adds) {
        line = addCopies(x.c, { pocket: pkPut(itemFromCard(x.c, { folder_id: fid, pocket: st.pocket })), qty: x.grade && !wish ? 1 : x.qty, finish: x.finish, condition: x.condition, folder_id: fid, lang: x.lang, note: x.note.trim(), tags: x.tags,
          ...(wish ? { alert_price: x.alert_price } : { marks: x, for_trade: x.for_trade, acquired_at: x.acquired_at, got: { acquired_how: x.acquired_how, purchase_price: x.acquired_how === "gift" ? null : x.purchase_price } }) });
        if (line.grade) gradedRefresh([line.id]);
      }
      toast(`Added ${adds.map(x => `${x.grade && !wish ? `${gradeText(x.grade)} ` : `${x.qty}× `}${x.c.name}${adds.length > 1 ? ` (${ownFinName(x.finish)})` : ""}`).join(", ")}${fid ? " to " + folderName(fid) : ""}`);
      if (!wish && adds.length === 1 && !fid && offBasic(line)) toast(`Added, but it doesn't show in your collection or count toward its value: ${basicsRuleText()} Settings can change that.`, 8000);
      preset.added?.(line);
    }
    if (preset.back) { preset.back(); return redrawBehind(!!preset.dock); }
    if (["card", "collection", "folder", "deck"].includes(route.v)) redraw();
  }, { back: preset.back, dock: preset.dock });
  const draw = () => { d.querySelector(".box").innerHTML = body(); }; d._moved = () => { cardFormRead(st); draw(); };      // another binder or deck: other counts
}
/** own: mark whether you own this printing, another one, or none. */
function cardTile(c, { name = true, onclick = null, miss = false, own = false } = {}) {
  const pr = Cards.price(c), foilOnly = c.prices?.usd == null && c.prices?.usd_foil != null;
  return `<div class="gc ${miss ? "miss" : ""}" onclick="${onclick || `go('card','${c.id}')`}"><div class="img" style="background-image:url('${esc(c.image)}')">
      ${own ? ownBadge(c) : ""}${pr != null ? `<span class="badge p">${foilOnly ? `<span class="fbadge">F</span>` : ""}${moneyK(pr)}</span>` : ""}</div>
    ${name ? `<div class="nm">${esc(c.name)}</div>${altTag(c)}` : ""}</div>`;
}
function download(name, text, type = "text/csv") {
  if (PHONE && NativeBridge.saveFile) { NativeBridge.saveFile(name, text); return; }
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
}
const csvCell = x => { const s = String(x ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const toCsv = rows => rows.map(r => r.map(csvCell).join(",")).join("\n");
/** sep: what's between the cells (some apps use ; or a tab). */
function parseCsv(text, sep = ",") {
  const rows = []; let row = [], cell = "", q = false, line = 1, start = 1;     // row.line = the file line it started on
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else { if (ch === "\n") line++; cell += ch; } }
    else if (ch === '"' && !cell.trim()) { q = true; cell = ""; } else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); row.line = start; rows.push(row); row = []; cell = ""; start = ++line; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); row.line = start; rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}

/* ------------------------------------------------------------------------------------------------ swipe between tabs
   Swipe left/right on any screen with tabs (deck list / stats / info, Cards / Sets, Collection / Tokens / Lists, Built / Ideas /
   All, a card's Versions / Rulings, the tabs inside the add sheets) to go to the next tab, like flipping through photos.
   Binder pages flip the same way. Sliders, text boxes, things that scroll sideways and the life counter keep their own
   gestures. */
(function swipeTabs() {
  let st = null;
  const sideScroll = el => { for (let e = el; e && e !== document.body; e = e.parentElement) { const o = getComputedStyle(e).overflowX; if ((o === "auto" || o === "scroll") && e.scrollWidth > e.clientWidth + 2) return true; } return false; };
  const scopeOf = el => el.closest("#sheet .box") || el.closest("main");
  function target(scope) {
    const tb = [...scope.querySelectorAll(".tabbar")].find(t => t.querySelector(":scope > button.on"));
    if (tb) { const bs = [...tb.querySelectorAll(":scope > button")]; return { tb, n: bs.length, i: bs.findIndex(b => b.classList.contains("on")), go: k => bs[k].click() }; }
    const r = scope.querySelector("#bk") && scope.querySelector(".pnav input[type=range]");
    if (r) return { pages: true, n: +r.max + 1, i: +r.value };
    return null;
  }
  const movers = (scope, tb) => [...scope.children].filter(c => !(tb && c.contains(tb)) && !c.classList.contains("fabs") && getComputedStyle(c).position !== "fixed");
  document.addEventListener("touchstart", e => {
    st = null; if (e.touches.length !== 1) return;
    const el = e.target, scope = scopeOf(el);
    if (!scope || el.closest("input,textarea,select,.life,.lfdlg,.fabs,nav.tabs,[data-noswipe]") || sideScroll(el)) return;
    st = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), scope, horiz: null, T: null, els: [] };
  }, { passive: true });
  document.addEventListener("touchmove", e => {
    if (!st) return; const dx = e.touches[0].clientX - st.x, dy = e.touches[0].clientY - st.y;
    if (st.horiz === null && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) {
      st.T = Math.abs(dx) > Math.abs(dy) * 1.5 ? target(st.scope) : null; st.horiz = !!st.T;
      if (st.horiz && st.scope.tagName === "MAIN" && !st.T.pages) st.els = movers(st.scope, st.T.tb);
    }
    if (!st.horiz) return;
    const k = st.T.i + (dx < 0 ? 1 : -1), edge = k < 0 || k >= st.T.n;            // nothing that way: rubber-band
    for (const el of st.els) { el.style.transition = "none"; el.style.transform = `translateX(${edge ? dx * 0.25 : dx}px)`; }
  }, { passive: true });
  document.addEventListener("touchend", e => {
    if (!st?.horiz) { st = null; return; }
    const s = st; st = null;
    const dx = e.changedTouches[0].clientX - s.x, fast = Math.abs(dx) / Math.max(1, Date.now() - s.t) > 0.45;
    const dir = dx < 0 ? 1 : -1, k = s.T.i + dir;
    const go = (Math.abs(dx) > innerWidth * 0.22 || (fast && Math.abs(dx) > 40)) && k >= 0 && k < s.T.n;
    if (s.T.pages) return go && bkTurn(dir);                                     // a binder page turns over instead of sliding
    if (!go) { for (const el of s.els) { el.style.transition = "transform .2s ease-out"; el.style.transform = ""; } return; }
    const finish = () => {
      s.T.go(k);
      if (s.scope.tagName !== "MAIN") return;                                    // sheets just switch
      const T2 = $("main") && target($("main")), els = $("main") ? movers($("main"), T2?.tb) : [];
      for (const el of els) { el.style.transition = "none"; el.style.transform = `translateX(${dir * innerWidth * 0.35}px)`; el.style.opacity = "0"; }
      requestAnimationFrame(() => requestAnimationFrame(() => { for (const el of els) { el.style.transition = "transform .22s ease-out, opacity .18s"; el.style.transform = ""; el.style.opacity = ""; } }));
    };
    if (!s.els.length) return finish();
    for (const el of s.els) { el.style.transition = "transform .14s ease-in, opacity .14s"; el.style.transform = `translateX(${-dir * innerWidth}px)`; el.style.opacity = "0"; }
    setTimeout(finish, 140);
  });
})();

/* ------------------------------------------------------------------------------------------------ the card picker
   The one card search used everywhere you pick a card: results with art as you type, best match first ("fear" puts
   Fear on top). opts: title, onPick(c) (tap a result), keepOpen (stay open to add several, e.g. trade),
   more(c, back) (the "⋯" on a row: printing, finish and quantity; back() reopens this search as it was),
   price(c) (price text, default market), dock (keep the page visible beside the search while cards are added to it). */
function cardFind(opts = {}) {
  const { title = "Add a card", onPick, keepOpen = false, more = null, price = c => money(Cards.price(c)), placeholder = "Card name", value = "", dock = false, was = null, set = null } = opts;
  const hint = `<div class="muted small" style="padding:16px 4px">${set ? `Type a card name, a number or a look, like <b>island</b>, <b>715</b> or <b>island surge foil</b>.` : `Type at least 2 letters of a card name. Add a set, number or look for one printing, like <b>island ltr</b>, <b>island trk 562</b> or <b>island ltr surge foil</b>. Or pick a set first.`}</div>`;
  const find = (q, live) => set ? setSearch(q, set.code, live) : cardNameSearch(q, 40, "", "", live), least = set ? 1 : 2;
  const d = sheet(`<div class="shead" style="margin:-14px -18px 12px">${esc(title)}</div>
    <div class="searchbar">${icon("search")}<input id="cfq" placeholder="${esc(placeholder)}" autocomplete="off" enterkeyhint="search" value="${esc(value)}"><button class="ib" id="cfx" title="Clear" ${value ? "" : "hidden"}>${icon("close")}</button></div>
    ${setChip(set?.code, set?.name, `data-set="pick"`, `data-set="any"`)}
    <div id="cfr" class="divs" style="margin-top:8px;min-height:220px">${hint}</div>
    ${keepOpen ? `<div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn primary" data-x="1">Done</button></div>` : ""}`, e => {
    if (e.target.closest("[data-x]")) { closeSheet(); return redraw(); }
    if (e.target.closest("#cfx")) { inp.value = ""; run(); return inp.focus(); }
    const sb = e.target.closest("[data-set]");
    if (sb) { const again = s => cardFind({ ...opts, value: inp.value, was: null, set: s });
      return sb.dataset.set === "any" ? again(null) : pickSet(Cards.sets(), set?.code, { dock }).then(s => again(s || set)); }
    const r = e.target.closest("[data-id]"); if (!r) return;
    const c0 = (d._res || []).find(x => x.id === r.dataset.id); if (!c0) return;
    const isMore = !!e.target.closest("[data-more]");
    if (keepOpen && !isMore) r.querySelector(".ad").innerHTML = `<span class="spinner"></span>`;
    return pickPrint(c0, inp.value).then(c => {
    if (!d.isConnected) return;                                         // closed while the printing was being looked up
    if (more && isMore) { const back = { ...opts, value: inp.value, was: { res: d._res, top: d.querySelector(".box").scrollTop } }; closeSheet(); return more(c, () => cardFind(back)); }
    if (!keepOpen) { closeSheet(); return onPick(c); }
    onPick(c); const end = r.querySelector(".ad"); end.innerHTML = `<span class="good">${icon("check")}</span>`;
    setTimeout(() => { if (end.isConnected) end.innerHTML = icon("add"); }, 900); if (!dock) toast(`${c.name} added`);         // docked: the card itself shows up on the page
    }); }, { dock });
  d.querySelector(".box").classList.add("find");
  const inp = d.querySelector("#cfq"); let t, seq = 0;
  const row = c => `<div class="li" data-id="${c.id}"><div class="thumb" style="background-image:url('${esc(c.image || cardImg(c.id))}')"></div>
    <div class="grow"><div class="t1">${esc(c.name)}</div>${altTag(c)}<div class="t2">${setIcon(c.setCode)} ${esc((c.setCode || "").toUpperCase())}${c.number ? ` #${esc(c.number)}` : ""} · ${price(c)}${ASKED.has(c) ? printLooks(c) : ""} ${mana(c.manaCost)}</div></div>
    ${more ? `<button class="ib" data-more="1" title="Printing, finish and quantity">${icon("more")}</button>` : ""}<div class="end ad">${icon("add")}</div></div>`;
  const first = () => { if (d._enter && d._for === inp.value.trim()) { d._enter = false; if (d._res?.[0]) d.querySelector(`[data-id="${d._res[0].id}"]`)?.click(); } };   // Enter waits for the results of what was typed
  function run(now = false) {
    clearTimeout(t); seq++; d._enter = false; d.querySelector("#cfx").hidden = !inp.value;
    t = setTimeout(async () => { t = null;
      const q = inp.value.trim(), my = ++seq, box = d.querySelector("#cfr"); if (!box) return;
      if (q.length < least) { d._res = []; box.innerHTML = hint; return; }
      if (!d._res?.length) box.innerHTML = `<div class="empty"><span class="spinner"></span></div>`;
      const res = await find(q, () => my === seq && box.isConnected); if (my !== seq || !box.isConnected) return;
      LOST.is(res.lost, () => { if (my === seq && box.isConnected) run(); });
      if (res.lost && d._res?.length) { if (!box.querySelector(".closenote")) box.insertAdjacentHTML("afterbegin", LOST.note(q)); return; }      // couldn't look it up: what was on screen stays
      d._res = res; box.innerHTML = (res.close ? closeNote(q) : "") + res.map(row).join("") || (res.lost ? LOST.html("document.querySelector('#cfq').oninput()") : `<div class="empty">No cards found.</div>`); d._for = q; first();
    }, now ? 0 : typeWait());
  }
  inp.oninput = () => run(); inp.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); if (t && d._for !== inp.value.trim()) run(true); d._enter = true; first(); } };
  if (was) { d._res = was.res; d._for = value.trim(); d.querySelector("#cfr").innerHTML = (was.res || []).map(row).join("") || hint; d.querySelector(".box").scrollTop = was.top; return d; }
  if (value) run(); setTimeout(() => inp.focus(), 60);
  return d;
}
/* the old inline name boxes (scanner, rules) now open the picker instead of a name-only dropdown */
document.addEventListener("focusin", e => {
  const inp = e.target.closest?.("[data-sugin]"); if (!inp) return;
  const fn = inp.closest(".sug")?.dataset.onpick; inp.blur();
  cardFind({ title: inp.placeholder || "Find a card", onPick: c => window[fn]?.(c.name, c) });
});

/* ------------------------------------------------------------------------------------------------ card pictures */
/** Pictures in long lists load when they're about to be on screen: a page of 150 cards used to download all of them, about
    13 MB. app.css hides a picture (html.lazy) until it gets .on here. Small ones use Scryfall's small size, a seventh of the data. */
const Pics = {
  SEL: ".thumb, .pthumb, .swart, .dtile, .gc > .img, .dline .art", ready: new Map(), io: null,
  /** The same picture in the same kind of spot. */
  key: e => e.classList[0] + e.style.backgroundImage,
  start() {
    if (!window.IntersectionObserver || !window.MutationObserver) return;
    this.io = new IntersectionObserver(es => { for (const x of es) if (x.isIntersecting) { this.io.unobserve(x.target); this.show(x.target, x.boundingClientRect.width); } }, { rootMargin: "500px 0px", scrollMargin: "500px 0px" });
    new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches(this.SEL)) this.add(n); for (const e of n.querySelectorAll(this.SEL)) this.add(e); } }).observe(document.documentElement, { childList: true, subtree: true });
    addEventListener("beforeprint", () => { for (const e of $$(this.SEL)) e.classList.add("on"); });
    document.documentElement.classList.add("lazy");
  },
  /** New on the page: shown at once if it was on screen before (a page that's drawn again doesn't blink), otherwise when it comes near. */
  add(e) {
    if (!e.style.backgroundImage) return e.classList.add("on");
    const small = this.ready.get(this.key(e)); if (small == null) this.io.observe(e); else this.on(e, small);
  },
  show(e, width) {
    const k = this.key(e), small = width > 0 && width * (window.devicePixelRatio || 1) <= (e.matches(".gc > .img") ? 150 : 175) && k.includes("cards.scryfall.io/normal/");      // the small size is 146 pixels wide
    if (this.ready.size > 5000) this.ready.clear();
    this.ready.set(k, small); this.on(e, small);
  },
  on(e, small) { if (small) e.style.backgroundImage = e.style.backgroundImage.replace("/normal/", "/small/"); e.classList.add("on"); },
};
Pics.start();
