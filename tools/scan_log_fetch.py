"""Gets the browser scanner's log (table scan_logs) with its pictures, to see what went wrong and test fixes on.
Needs a pass, good for an hour, made in the database: select public.scan_log_pass();
    SCAN_PASS=... python3 tools/scan_log_fetch.py OUT_FOLDER [after, e.g. 2026-12-31T00:00:00Z]
Writes scans.json and <id>.jpg. They're other people's pictures: keep them out of the repo, and delete them afterwards."""
import json, os, pathlib, sys, urllib.request
URL = "https://unfevuftxztcaaiwlimq.supabase.co/functions/v1/scan-log"
# the public (anon) key: it only gets a request to the function, which then checks the pass
KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVuZmV2dWZ0eHp0Y2FhaXdsaW1xIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczMDM0MTYsImV4cCI6MjExMjg3OTQxNn0.P6tegEtxCJ0dhLWfGa8VUt59jWu01H5ETnw0kuBXWWU"
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True); rows, ask = [], {"after": sys.argv[2]} if len(sys.argv) > 2 else {}
while True:
    q = urllib.request.Request(URL, json.dumps(ask).encode(), {"Content-Type": "application/json", "Authorization": "Bearer " + KEY, "apikey": KEY, "x-scan-pass": os.environ["SCAN_PASS"]})
    got = json.load(urllib.request.urlopen(q))["rows"]
    for r in got:                                  # the links only last 10 minutes
        if pic := r.pop("pic"): (out / (r["id"] + ".jpg")).write_bytes(urllib.request.urlopen(pic).read())
    rows += got
    if len(got) < 60: break
    ask["before"] = got[-1]["at"]
(out / "scans.json").write_text(json.dumps(rows, indent=1)); print(len(rows), "scans,", len(list(out.glob("*.jpg"))), "pictures")
