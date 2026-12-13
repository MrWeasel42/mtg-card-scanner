# main_board_v3 (compact Pi HAT that sits OVER the Pi) - WORK IN PROGRESS, NOT FAB-READY

- Board sits on top of the Pi on 4 standoffs (all four Pi M2.5 holes, H1-H4). Right edge stops at Pi x=65 mm so USB/Ethernet stay open.
  Use a 16 mm GPIO extender and 15-16 mm standoffs (Pi 5 Active Cooler). Dry-fit first. No separate M3 holes.
- Best routed candidate: run_c2 (90 x 94 mm). Placement-only floor with 4 holes: about 88 x 90 mm.
- J5 = spare Pi 5 cooler header (JST-SH 4-pin), J6 = 5 V out for the display.

## Open items (2026-12-13)
- 3 nets unrouted on run_c2: A_OA1, B_OA1, B_OB1 (TMC2209 motor outputs to the JST connectors). Autorouter and my patcher both fail
  at the TMC2209 pins 24/26; needs a hand route in KiCad.
- v2 and early v3 had 0.15 mm traces on every net (net classes were not saved). Fixed via netclass_patterns in main_board_v3.kicad_pro.
  Widths now: 24V 0.8, 5V/6V 1.0, motor 0.3-0.4, loads 0.6, 3V3/1V1 0.2 mm. Still marginal for 5 A rails: use 2 oz copper + pours.
- Autorouter put some +24V traces on the inner GND layer (In1); review.
- Do not order until fixed. Nothing is committed or ordered.

## STATUS 2026-12-13 (final candidate): main_board_v3_final.kicad_pcb
- 88 x 90 mm, 4-layer, Pi HAT over the Pi on 4 M2.5 standoffs (use 16 mm extender + 15-16 mm standoffs for the Pi 5 Active Cooler; dry-fit first). J5 = fan header, J6 = 5 V display.
- DRC: 0 clearance / 0 short / 0 unconnected. Remaining notes are cosmetic (silk, lib, via-diameter) plus 2 vias with 0.2 mm drill.
- Widths (len-weighted): +24V ~1.0 mm, +5V/+6V ~1.1 mm, loads ~0.8, switched rails ~0.85, motor outputs 0.3-0.5 mm. ORDER WITH 2 oz OUTER COPPER.
- Some +24V / +5V / motor traces run on In1 (the GND plane layer), splitting the plane locally.
- Fab files: ../fab_v3 (gerbers zip, BOM, CPL).
- NOT verified against datasheets: TMC2209 pin table/sense/VREF, RP2040 support parts, LM22678 6 V feedback resistors, Pi 5 backfeed via pins 2/4, USB-C clearance.
- v3 supersedes v2; v2 used 0.15 mm traces everywhere and must not be fabricated.
