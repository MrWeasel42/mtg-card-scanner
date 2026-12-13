# Bin board v1 (draft, future iteration)

One identical board per bin (9 total). Plugs in: door servo, beam emitter, beam receiver, VL53L1X distance sensor. Chains to the next board with a locking 8-pin JST XH cable.

Status: placed, autorouted (Freerouting 1.9.0), KiCad DRC clean (only the harmless 'library not configured' warnings), Gerbers + BOM + placement file exported to `fab/`. NOT bench-tested, firmware not written, and nobody has reviewed the netlist yet. Do not order until the current machine works and the netlist has had a second pair of eyes.

Fab files: `fab/bin_board_gerbers.zip` is what PCBWay's bare-board upload wants (2 layers, 58 x 36 mm, 1.6 mm FR4). `fab/bin_board_BOM.csv` and `fab/bin_board_CPL.csv` are only for PCBWay assembly.

## Chain connector (J1 in, J2 out, wired straight through)

| Pin | Signal |
|---|---|
| 1, 2 | +6 V (two pins: servo current) |
| 3, 4 | GND |
| 5 | SDA (3.3 V I2C, pull-ups live on the main board) |
| 6 | SCL |
| 7 | ENUM: board N's output goes to board N+1's input (address handout) |
| 8 | spare |

## Chip (U1 ATtiny1616-SU, SOIC-20) pin use, verified against KiCad's symbol

| Pad | Pin | Use |
|---|---|---|
| 1 | VCC | +3.3 V |
| 20 | GND | GND |
| 10 / 11 | PB1 / PB0 | chain SDA / SCL (hardware I2C slave) |
| 9 | PB2 | servo pulse, through 220 ohm to J3 |
| 5 | PA7 | beam receiver input (10 k pull-up) |
| 2 / 3 | PA4 / PA5 | software I2C to the VL53L1X (4.7 k pull-ups) |
| 4 | PA6 | ENUM in |
| 12 | PC0 | ENUM out |
| 13 | PC1 | status LED |
| 16 | PA0 | UPDI programming (J7) |

## Field connectors (2.54 mm headers, take normal Dupont sockets)

- J3 servo: GND, +6 V, signal (standard servo order)
- J4 beam emitter: +3.3 V, GND
- J5 beam receiver: +3.3 V, GND, signal (white wire assumed to be signal: check the Adafruit 2168 receiver before plugging in)
- J6 distance sensor: +3.3 V, GND, SDA, SCL (Pololu VL53L1X order: check the board silkscreen)
- J7 UPDI: +3.3 V, UPDI, GND. Program with the board powered from the chain 6 V, and connect only UPDI + GND from the programmer.

## Power

- U2 AMS1117-3.3 (input up to 15 V; the AP2114 first considered tops out at 6 V, too close to the servo rail). Pinout verified in KiCad's library: 1 GND, 2 VO, 3 VI, tab VO.
- C2 is a 22 uF tantalum on the 3.3 V output. The AMS1117 wants that kind of capacitor for stability. Mind polarity (pad 1 = +).
- C5 100 uF holds up the 6 V rail at the servo.
- The 6 V strip joining both chain connectors is a 3 mm bottom-layer track. Carries roughly 3 A continuously; fine for one servo at a time, to be reviewed with the main board's 6 V budget.

## Re-check against the requirements (2026-12-12, after the HAT)

| Requirement | Result |
|---|---|
| Arrives assembled, no soldering | Board parts (chip, regulator, caps, LED, JST and header connectors) are all in the PCBWay assembly BOM. Two catches below. |
| Daisy chain, one cable between boards | Yes: J1 in, J2 out, 8-pin XH, straight through. Matches the HAT's J7 pin for pin. |
| Tiny chip per bin | Yes: ATtiny1616. |
| Sensors and servo plug in | Yes: all Dupont-style headers. |
| One board swap fixes a bin | Yes: addresses are handed out at boot by the ENUM chain, so a replacement board needs no setup. |

Catches that break "ready out of the box":
1. **The ATtiny arrives blank.** Each board needs the firmware flashed once through the UPDI header (J7) with a cheap UPDI programmer, or ask PCBWay whether they will pre-program the chip from a file you supply. Firmware is not written yet.
2. **The Pololu VL53L1X carrier ships with its header pins loose.** Using it as-is means soldering pins. Buy a version with pins pre-soldered, or have the cable plug into a connector that is already fitted.
3. Unverified: the beam emitter on 3.3 V (the Adafruit 2168 pair should include its own resistor; confirm) and which wire of the receiver is signal.

## Firmware (not written yet)

I2C slave on PB0/PB1, servo pulse on PB2, beam read on PA7, soft-I2C VL53L1X driver on PA4/PA5, ENUM handshake: a board ignores the bus until its ENUM-in is high; the main board assigns it an address, then the board raises ENUM-out for the next one.

## Files

- `build.py` makes `bin_board.kicad_pcb` (placement, nets, outline, pours).
- `route.sh` runs the whole pipeline: place, autoroute (needs the Freerouting jar at /tmp/fr/fr.jar), `apply_ses.py` loads the result, then DRC.
- `apply_ses.py` reads Freerouting's .ses output into the board (KiCad 7's own importer needs the GUI) and adds GND stitching vias.
