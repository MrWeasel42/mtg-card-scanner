"""Writes the cable and shaft lengths the guide quotes (cuts.json) from the CAD. Run after a design change, before the guide.
The sleeve lengths in cuts.json are typed in by hand (not in the CAD) and stay as they are."""
import json, math, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
for d in ("cad", "audit"): sys.path.insert(0, os.path.join(HERE, "..", d))
import wiring
from sorter import DRIVE_X, END_SHAFT_X
from extras import extras
P = os.path.join(HERE, "cuts.json")
d = json.load(open(P))
d["runs"] = [dict(cable=r["cable"], frm=r["frm"], to=r["to"], route=r["route"], run=round(r["run"]), need=math.ceil(r["run"] * 1.15 / 10 - 1e-9) * 10,
                  have=r["have"], use=r["use"], stage=r["stage"]) for r in wiring.runs()]
E = extras()
for k in d["shafts"]: d["shafts"][k] = round(E[k].val().BoundingBox().ylen, 1)
d.pop("takeup", None)
d["drive_inner_dx"] = round(END_SHAFT_X - DRIVE_X, 2)      # the drive in the end module's inner holes (3 bins), against where it ends up
json.dump(d, open(P, "w"), indent=1)
