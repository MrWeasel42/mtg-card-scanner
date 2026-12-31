/* Unzips the website's card database and builds its indexes away from the page: on the page itself that froze every tap for
   a second or two. webcat.js sends { gz, index, names }, or no index to check that a new week's file is fine, and gets the
   finished bytes and the list of names. */
"use strict";
importScripts("../vendor/sqlite/sql-wasm-browser.js");
onmessage = async e => {
  try {
    const { gz, index, names: list } = e.data;
    let bytes = new Uint8Array(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    if (String.fromCharCode(...bytes.slice(0, 6)) !== "SQLite") throw new Error("not a database");
    if (!index) return postMessage({});
    const db = new (await initSqlJs({ locateFile: f => "../vendor/sqlite/" + f })).Database(bytes);
    db.run(index); const names = db.exec(list)[0].values.map(r => r[0]); bytes = db.export(); db.close();
    postMessage({ bytes, names }, [bytes.buffer]);
  } catch (err) { postMessage({ error: String(err?.message || err) }); }
};
