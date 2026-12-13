# PCBWay order settings + design headroom check (2026-12-13)

Upload the zip only (bare board quote). BOM/CPL are for assembly, which you are NOT ordering yet.

## Main board (Pi HAT)  ->  main_board_v3_gerbers.zip
Tab: Standard PCB
- Board type: Single pieces | Different design in panel: 1
- Size: 88 x 90 mm | Quantity: 5
- Layers: 4
- Material: FR-4, TG150 (S1000H TG150)
- Thickness: 1.6 mm
- Min track/spacing: 5/5 mil   (board has 0.15 mm traces and 0.127 mm spacing; 6/6 would be rejected)
- Min hole size: 0.3 mm        (smallest drill on the board is 0.3 mm)
- Solder mask: any (green is cheapest) | Silkscreen: White
- Edge connector: No
- Surface finish: HASL lead free (ENIG is optional/cosmetic)
- Via process: Tenting vias
- Finished (outer) copper: **2 oz recommended** (see motor-trace note below). 1 oz works only if motor current is set <= ~1 A.
- Inner copper: 1 oz
- Remove product No.: No
- Do NOT tick "Via in pad" (there is none now).

## Bin board (one per bin)  ->  bin_board_gerbers.zip
Tab: Standard PCB
- Size: 58 x 36 mm | Quantity: 10 (9 bins + 1 spare)
- Layers: 2 | Thickness: 1.6 mm | FR-4
- Min track/spacing: 6/6 mil (board uses 0.4 mm traces, 0.2 mm spacing)
- Min hole size: 0.3 mm
- Outer copper: 1 oz | Surface finish: HASL lead free | Tenting vias
- Draft design: not bench-tested, netlist not reviewed.

## Headroom check (from the BOM and board; datasheets NOT re-read)
OK:
- 24 V input: PSU 24 V, rail parts rated 35-50 V (bulk caps 35 V, ceramics 50 V, SK56 60 V, LM22678 up to 42 V in). TVS SMBJ26A.
- TMC2209 VS limit is about 29 V operating (30 V abs max): about 5 V of headroom on 24 V. Do not hot-plug motors.
- AO3400A load switches: 30 V part on 24 V loads with SS34 flyback diodes = about 6 V headroom. OK for fan/lights/sheen.
- 5 V and 6 V caps are 16 V parts (derated fine). AMS1117 3.3 V from 5-6 V: about 0.5 W worst case, OK.
- Buck inductors 6.8 uH Isat >= 8 A for 5 A converters. Fine.
- Bin boards: 6 V chain, 100 uF 16 V and 22 uF 16 V caps. OK.
Watch:
1. Motor traces (0.25-0.5 mm) at 1 oz carry only about 0.9-1.5 A. TMC2209 can do 1.7 A RMS here. Use 2 oz copper or keep motor current <= 1 A.
2. Sense resistors R11/R12/R16/R17 are 0.11 ohm 1206. At 1.5 A RMS they dissipate about 0.25 W, which is the limit of a normal 1206. Buy 0.5 W-rated parts (or keep current low).
3. 24 V / 5 V / 6 V traces are about 1.0-1.2 mm. At 1 oz that is roughly 2.5-3 A, below the 4.5 A PSU limit. Typical use is fine; everything at full load at once is not (roughly 113 W worst case vs 108 W PSU).
4. Bin chain connector (JST XH, about 3 A per pin, two pins for 6 V): fine if only a few servos move at once.
5. Unverified against datasheets: TMC2209 pin table/sense/VREF, RP2040 support parts, LM22678 6 V feedback resistors, Pi 5 back-feed through pins 2/4, USB-C clearance. Bench-test with a current-limited supply before connecting motors.
