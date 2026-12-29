# Assembly guide v3: what was checked, and how

## Checked in the CAD (collision sweeps, audit/check_paths.py)
A part is moved along its install path from its final spot; the path passes if it never overlaps anything already fitted.

| Step | Result |
|---|---|
| Feed and exit rollers drop in from above, before any shaft | pass |
| Roller after the feed shaft is in (old order) | impossible (fails) |
| Exit pulley slides straight in from the front, rollers in | pass |
| Feed pulley: blocked at its own height, free if brought in about 105 mm lower, then lifted | pass (two-stage path) |
| Feed and exit shafts pushed in from the back with rollers + pulleys in place | pass |
| Standoff, coupler before motor, motor | pass; coupler after motor is impossible |
| Idler pulley before its rod; rod from outside | pass; rod before pulley is impossible |
| Pressure bridge, tray, tower | pass |
| PSU slides in from the open +X end with the feeder base already bolted down | pass |
| PSU lowered from above (any base state) | fails, so it is not done that way |
| Scan floor slides in from +X (cannot be lowered from above) | pass |
| Door from below before servo; servo from the hopper side; hinge pin from the module end before the next module | pass (earlier 22-sweep motion audit) |
| End ramp from below | pass |

## Data-derived (cad/wiring.py, CAD mesh bounds)
- Every wire length is run length x 1.15 slack, rounded up to 10 mm; ready-made cables are compared with that figure (cuts.json).
- Shaft lengths come from the placed meshes: feed 132.5, exit 116.0, drive 124.5, pressure axle 40.0, idler rods 23.2 mm.
- Every one of the placed parts appears in a step. The check found one missing, the ninth bin's distance sensor, and it is now in the end-bin step.
- Back wire channel is 28 mm tall (z 28 to 56); the sleeve length for the bin bus is the channel run (462 mm) plus 48 mm.

## 10 bins on the 3000 mm belts (section T)
Checked in the CAD: every screw's thread, length, head room and key access (audit/joints.py), every pair of parts for overlap
(audit/pairs.py), the drive shaft, belts, fins and card-stop ribs with the shaft in either pair of holes, and how much belt the
sliders and the spare joint plates take up (cad/end_checks.py), all cable lengths (cad/wiring.py) and the whole machine as 10 bins
and as 3 bins (cad/fitcheck.py). Reasoned only: threading the belts by hand, reaching the fin screws, and how short a print can come
out (the spare plates cover about 0.6 % on the shaft distance; no print has been measured).

## Reasoned, NOT checked in the CAD (verify on the first fit)
- Belt threading: the belts' final path is modeled, putting them in is not. The order (belts in from the open end, then drive pulleys and shaft, then end cap, then fins) is reasoned. Do a dry run with a scrap belt.
- Fin screw access, hall-sensor jumper push-on from the bay, and heat-shrink room are reasoned.
- Sleeve lengths (200 mm Pi loom, 510 mm bin bus) are my recommendation. The repo only specified the 1/4 in braided sleeve for the Pi loom.
- Beam-sensor leads: the parts list says 'Dupont crimped on the leads' but lists no crimper. The guide proposes solder + heat-shrink onto cut servo extension cables.
- Optional filed flats under the grub screws are a suggestion, not in the CAD.
