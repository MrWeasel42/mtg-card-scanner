# Design audit, rev H (Nov 22, 2026)

Every printed part, every screw, every cable, every moving part and every install step, checked against the real CAD
before more filament goes into the prototype. All the checks are scripts in `hardware/audit/` (run them all with
`audit/run_all.sh`); they run again after every change until everything passes.

## What is checked

| Check | Script | Result |
|---|---|---|
| Every placed part against every other part (173 parts + bought bodies), boolean overlap | `pairs.py` | 0 unexpected overlaps |
| Every screw on its real axis: holes line up, clearance in the clamped parts, thread engagement (insert / pilot / nut / T-nut / motor), tip doesn't bottom out or hit anything, head has room, a key reaches it **with only the parts that are on at that step** | `joints.py` + `joint_table.py` | 51 / 51 joint groups pass |
| Wall round every heat-set insert and M2 pilot | `insert_walls.py` | all >= 1.15 mm (inserts >= 1.6) |
| Every cable route (50) through real openings only, never through material | `wires.py` (routes in `cad/wiring.py`) | 50 / 50 clear |
| Doors 0-65 deg, links + horns + screw heads 0-63 deg, against every part and every cable | `motion.py` | pass |
| Install moves: tray in/out, tower off, gate lift, pressure roller float, lid off with the camera, PSU slide-in, servo into its bracket, door up from below, hinge pin in, hub boards through the window, bins out | `motion.py` | pass |
| Raw, single-sleeved and double-sleeved card: every pose from the hopper to the bottom of a bin | `sim.py` | no collisions |
| Every printed part in its print orientation: bed fit, islands, overhangs, bridges, thin walls, sealed voids | `printability.py` | see the print notes |
| The original fit check (bought parts at datasheet size, fin path, card lane, belt loop, cable lengths) | `cad/fitcheck.py` | 207 / 207 |
| Pictures and a video from the same meshes | `render_stills.py`, `video.py` | `renders/` |

## What was wrong, and what changed

Nothing below has been printed yet except where it says so. **Already printed and still good:** fit coupon, both motor
standoffs, and all of plate 1 (screen cradle, 9 servo links, wall mount, exit rollers, feed roller) are unchanged.
**Reprint:** the gate (v3 could never be adjusted, see 1).

1. **Gate couldn't work.** Its nut trap was 4 mm wide (an M3 nut is 5.5), its screw hole was 1.5 mm off the tower's,
   it could slide out of the open track, and there was ~0 travel. The 3 deg lean also tipped the foot 1.4 mm across
   the card, so two cards could slip under the high side. **v4:** the gate hangs on an M3 x 12 (insert in its top,
   clearance hole + jam nut on the tower boss), slides in a closed track with a 45 deg underside, and its underside is
   cut level across the card (the gap is now even: 1.03 at the entry, 0.48 at the exit end, the same on both sides).
   Travel 1.3 mm. Gaps: raw 0.45, single 0.70, double 0.85.
2. **Rail screws couldn't go in.** The base's walls sat over the M5 heads, the back wire channel covered every
   module's back rail screws, and an M5 x 10 only reached 2.2 mm into the T-nut. Feet are now counterbored (4.2 mm in
   the T-nut), the base walls are notched round the heads, and the channel has a gap at every back screw.
3. **PSU cradles were inside the scan module's feet** (2 cm3 overlap each) and screwed into the PSU's vented cover.
   New U cradles hang between the walls (M3 x 12 from outside into captive nuts), the PSU slides in from the feeder end
   and is held by a zip tie. It moved toward the front: the IEC inlet's body and lead bend needed the room behind it.
4. **Screen wall mount floated 9 mm off the wall** and its holes lined up with nothing. It now sits flat on the scan
   module's front wall on 2 inserts (the pod's standoff grew 9 mm so the screen is where it was).
5. **Hood feet:** the front pair had no inserts under them, the back pair was 1 mm off. Feet now land on inserts at
   X 228 (scan walls) and X 363 (bin module 1). Wall-top inserts had 0.9 mm of wall: outward bosses, inserts moved out.
6. **Bay cover holes didn't line up** with the base's inserts; fan holes had no clearance. Full-width cover, fan moved
   clear of the SKR's plugs, cover raised above the rail screw heads.
7. **Feed motor standoff:** 2 of its 4 inserts were above the top of the base; the rest had 4 mm of wall. The back
   wall is thickened and a tab rises above the hopper floor for the upper pair.
8. **Start-idler tension screws were in the base's end face**, hidden behind the scan module's wall. The stub now
   sits in an `idler_slider` in a pocket in each post; the screw comes from the hopper side.
9. **Electronics tray couldn't go in**: wider than the window, narrower than the rails. 122 mm tray on two ledges,
   2 hold-down screws; SKR moved 4 mm so the left screw can be reached.
10. **Scan floor had nothing holding it up.** It now rests on ledges along both strips.
11. **Module end-face screws couldn't be fitted** (blind holes both sides); **the end cap had no screws.** Removed;
    the end cap screws into end-face inserts; **joint plates** tie each module's walls to the next.
12. **Side walls couldn't print as noted.** On their outer face the wall floated 17 mm above the bed (huge supports),
    and the front sides (245 tall) didn't fit the bed. Back and scan walls now print **upright** with a 45 deg gusset
    under the strip and pointed window roofs; bin/end front sides lost their posts (they made them too tall), hang
    from the tie bar + joint plate, and print flat. Bins are located by two fingers under the front wall.
13. **Doors couldn't open.** The front "rest ledge" was right under the door's free edge, which swings down. Removed:
    the servo holds the door shut.
14. **Doors couldn't be fitted.** The barrels had to come up through the strip (notches were closed underneath) and
    the second barrel and the door's edge passed through the servo bracket. Notches open underneath, second barrel
    shorter, a notch in the door at the bracket. Order is now door, then servo.
15. **Servo couldn't slide into its bracket** (its tabs hit the strip): the gusset is notched over its path.
16. **Tie bar's insert hole (4.7) was in a 4 mm bar** (broke out both faces). 8 mm bosses at the ends.
17. **End ramp ran into the back strip.** Trimmed.
18. **Card-clear sensor housing hit the exit shaft** (which slides 2 mm to tension the loop). Sensor moved to X 124.5;
    `after_clear_mm` 10 -> 13 in config.yaml so the tail still clears the nip before a fin comes down.
19. **Snap-in IEC inlet needs a 1-2.5 mm panel**, the plate was 4: thinned to 2.5 round the cutout.
20. **M2.5 screws** (SKR, camera, PCA9685) aren't in the kit, and the camera plate's holes were too big to thread.
    All M2 x 8 self-tapping into 2.1 pilots now.
21. **Sheen cap:** an M3 x 8 couldn't reach through it, and the hood's insert holes were 5.4 deep for a 5.7 insert.
    Counterbores + M3 x 12, deeper holes.
22. **Link to horn:** an M2 x 8 runs 1 mm into the servo case. M2 x 6.
23. **Fin lanes ran out to the door/floor edges**, leaving a 7 mm unsupported strip when printed face down. Lanes stop
    0.9 mm short; fin fingers 0.5 mm narrower.
24. **Hopper floor was a 112 mm bridge.** Two webs underneath: 32 / 42 / 32 mm spans.
25. Small ones: sealed void in the tray ledges, O-ring hooks that started in mid-air, the bin-level sensor's view
    clipping the front wall's edge, bearing seats in upright walls (now teardrops), track-motor insert 0.65 mm from
    the end face (end module 3 mm longer), hub boards re-laid out under the new window, bins offset 0.75 mm so raw (88)
    and sleeved (91) cards both clear their walls.
26. **Cables:** many routes in WIRING.md went through walls and motors (they were straight-line estimates). All 50
    are re-routed through real openings; the feeder base now has a stub of the back channel, so the looms go from the
    bay straight into it.

## Round 2: checks from the 3D-printing videos (19 videos, transcripts read)

New automated check, `audit/tips_check.py` (in `run_all.sh`), on every printed part in its print orientation:
sideways holes of 5 mm or more without a teardrop roof, holes that start in mid-air above a counterbore, rounded
(not chamfered) first-layer edges, and tall parts on a narrow footprint. The printability check also got two fixes:
the end ramp is now checked ramp-face-down (it was checked on a 4 mm edge), and a one-slice slicing artefact no
longer reports a fake 120 mm overhang.

27. **Screen pod cover** was set to print "back face down", but the GoPro standoff stuck 52 mm out of that face, so it
    would have balanced on the tab's tip. The standoff is now its own part, **pod_standoff** (PETG, flat bottom down,
    layers along the standoff, no supports, 1.5 mm fillets at the prong roots). It is held by 2 x M3 x 12 from inside
    the empty cover, through a 2 mm pad on the back wall, into 2 inserts in the standoff. The cover's ear tabs got
    45 degree gussets underneath with head pockets, so the cover prints with no supports.
28. **Bin-module front walls** (print flat on their outer face) had 3 mm wall-top bosses for hood inserts at both
    ends. Only the scan module carries the hood, so on a bin module they did nothing except hold the whole wall 3 mm
    off the bed. Removed from bin modules (both sides). The hood's two right feet, which went into bin module 1's walls, now go into the scan module's walls at X 349 (the hood still overhangs the joint by 17 mm). Inserts: 74 / 134 in total now (were 78 / 162).
29. **Motor standoffs:** printed on a side wall, the top wall is a 22 mm bridge (the sag you saw). New orientation:
    stand it on its open side, so every wall is vertical (no bridges, no supports); the 23 mm motor bore is a teardrop
    for that orientation. The two you printed work as they are: the sag is on an inside face nothing touches.
30. **Front end wall:** prints on its outer face, so the 5.5 mm shaft hole started in mid-air over the 16.3 mm bearing
    seat. The STL now has a 0.2 mm sacrificial skin there (it's only in the print file, not the assembly): the printer
    bridges it first and lays a flat bearing shoulder on top. Cut it out with a hobby knife before fitting the bearing.
31. **Tall upright walls** (scan, bin and end back walls, scan front wall: 225 mm on a 25 mm wide foot): print notes now
    call for an 8 mm brim, glue stick, the long edge front-to-back (along the bed's travel), and slower outer walls on
    the top half.
32. **Hub boards on foam tape:** clip the header solder tails flush first (or double the tape) so they sit flat.
33. **Fit-test pieces:** `stl/test_sections/` has three 1-2 h pieces cut out of the long prints: the feeder base's
    roller seats and slider pocket, a bin back wall's hinge knuckles and servo bracket, and the end wall's bearing seat
    with the skin. Print them with the final profile before the 19 h feeder base.
34. Already in the design, so nothing to change: teardrop seats, chamfers under overhangs, walls at least 2 lines,
    O-rings on printed rollers, inserts in thick bosses, dark matte PLA for covers, 100% infill for small loaded
    parts.

35. **Servo bracket pilots (bin back walls, Dec 21):** the servo's tab holes are 27.8 mm apart on a 23.54 mm body, so
    only 0.85 mm (0.033 in) of the 3 mm plate sat between each M2 pilot and the servo pocket; the self-tapping screw
    would crack that sliver, and the top one sat on the pocket's 12 mm (0.47 in) roof bridge. Each pilot now runs on
    into a 6 x 6 mm boss behind the plate (45 degree chin, prints upright): 5.5 mm of thread on the solid 3/4 of the
    hole, at least 1.95 mm of wall round it. A print-only 0.9 mm rib splits the roof bridge into two 5.6 mm spans:
    snap it out before the servo goes in. `insert_walls.py` checks the servo pilots on that solid 3/4 (the body side
    can't be thicker than the servo's own tab).

36. **10 bins on straight 3000 mm belts (Dec 29):** the belts are 72 mm (2.8 in) longer than a plain 10-bin loop, so the end
    module is 38 mm (1.5 in) longer and its walls have two sets of shaft and motor holes: inner = the 3-bin machine's 1220 mm
    belts, outer = 10 bins. This replaces the bolt-on take-up module (guide wheels, sliding idlers, card stop). The end cap's
    three ribs stop a card that overshoots the ramp. The start sliders take up 2997 to 3011 mm of belt; spare joint plates
    (`joint_plate_plus2`, `joint_plate_plus4`) add 4 or 8 mm if the prints come out short. Bin 9's beam receiver is on
    the MCP23017's second port (GPB0), which the sorter software didn't read before. `cad/end_checks.py` checks both setups.

## What the simulation can't prove (check on the prototype)

* Feeding: friction of the O-rings vs the gate pad, and how the stack weight behaves near empty.
* Belt tension and fin timing (set with the fin gauge), servo holding torque with a card on the door.
* Bearing seats printed sideways (now teardrops): if a 625/685 is loose or tight, ream or shim; the fit coupon tested
  these sizes printed flat.
* Supports are still needed under: the card-clear sensor pocket (base), the hood's pads and LED ledges, the scan back
  wall's strip over the belt-home sensor, the end back wall's strip over the ramp flange. Turn on elephant-foot
  compensation (0.15 mm) for the parts that slide (gate, slider, tray).
