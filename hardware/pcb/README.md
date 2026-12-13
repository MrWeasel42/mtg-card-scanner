# All-in-one PCB plan (draft 1, 2026-12-12)

Scope (Eric, 2026-12-12): this is for a FUTURE iteration. The current machine is built as is, with the PCA9685 / MCP23017 / TCA9548A boards and the SKR Pico, and must be proven working first. No boards get ordered until then. For now: design to costing level and produce an estimate.

Goal (Eric): far less hand wiring. Everything plugs into one main board in the bay, and each bin gets a small board that daisy-chains back to it. Fabrication at PCBWay.

Nothing here is laid out yet. This is the architecture to agree on before any layout work. Pin numbers for the motor side come straight from `machine/klipper/printer.cfg`; everything else is proposed.

## What the boards replace today

| Today (hand wired) | On the new boards |
|---|---|
| BIGTREETECH SKR Pico (RP2040 + 2 x TMC2209 + MOSFETs) | RP2040 + 2 x TMC2209 on the main board, same GPIO map, so `printer.cfg` stays as is |
| PCA9685, MCP23017, 2 x TCA9548A, Pololu 3.3 V regulator on module 2's back panel | gone: their jobs move to the per-bin boards and the main board |
| 6 V step-down module (door servos) | on the main board (a buck regulator), or the module plugs in on a header |
| Splices, junction, ~50 loose jumpers | connectors only |
| Mean Well 24 V supply, IEC inlet, Pi 5 V converter in the pod | unchanged (mains stays off the PCB) |

## Recommended layout

```
 Pi 5 (screen pod) ── existing loom: USB-C to the RP2040, I2C pins 3/5/9 ──┐
                                                                            v
 24 V PSU ──> MAIN BOARD (in the bay, where the SKR Pico sits)
   • RP2040 (Klipper, USB to the Pi)        • 6 V buck for servos
   • 2 x TMC2209: feed motor, track motor   • 3.3 V regulator
   • HE0/FAN2/FAN3 style MOSFET outputs: hood LEDs, sheen LED, bay fan
   • inputs: card-clear, belt-home, 2 x tower-ID hall sensors
   • one 6-pin chain connector ──────────────┐
                                             v
                  BIN 1 ── BIN 2 ── ... ── BIN 8 ── BIN 9 (end, sensor only)
```

The Pi stays in the screen pod and keeps the loom it has now, so the Pi-side software barely changes. The main board takes over the SKR Pico's place and the hub's place.

## Per-bin board (one per bin, same board, bin 9 leaves the servo/beam parts unpopulated)

Plugs in: door servo (3-pin), beam emitter (2), beam receiver (3), VL53L1X distance sensor (4).
Chain connector in and out (6-pin): 6 V, GND, SDA, SCL, CHAIN_IN, CHAIN_OUT.

Open design point: with a daisy chain every bin board needs its own I2C identity, and all eight VL53L1X sensors share address 0x29. Two ways:
- **A (recommended): a tiny MCU on each bin board** (for example a CH32V003 or ATtiny) acting as an I2C slave. It makes the servo pulse, reads the beam, talks to its own sensor, and gets its number from the CHAIN_IN/CHAIN_OUT wire at power-up. Cost: about $1 per board and a small firmware to write and flash once.
- B: no MCU, parallel signals on a wider ribbon cable. Simpler boards, but the ribbon needs about 25 wires, which brings back the bulk you want to remove.

I2C over a chain of about 1.3 m (51 in) with 9 nodes is marginal at normal speed. Plan: 100 kHz, 2.2 k pull-ups on the main board only, and a differential I2C buffer pair (PCA9615) if testing shows errors.

## Power

- 24 V from the Mean Well LRS-100-24 (108 W). Motors, LEDs and the 6 V buck draw from it.
- 6 V rail for 8 servos: size the buck for 5 A (the YRDZXG module used now is 5 A), and put a fuse or resettable fuse on the chain output.
- 24 V never goes down the chain. Only 6 V, so a short at a bin cannot see 24 V.
- Chain cable: 22 AWG for the 6 V pair. Wire runs: servo current is the limit, not I2C.

## Safety and fab rules for this project

- Mains stays on the IEC inlet and the Mean Well. No mains traces on any board.
- Add reverse-polarity protection and a fuse on the 24 V input.
- Order 5 boards first and bench-test on the bench supply before it goes in the machine.
- Each board needs a clearly named connector for every cable (silkscreen: "SERVO 1", "BEAM TX", etc.) so the assembly guide can name them.

## Steps from here

1. Decisions below.
2. Schematic for the main board (RP2040 + 2 x TMC2209 + MOSFETs + buck + connectors).
3. Schematic for the bin board (option A or B).
4. Layout, design-rule check, then Gerbers and a bill of materials for PCBWay.
5. Update the assembly guide: connector-by-connector wiring replaces the hub steps.

## Decisions (Eric's sketch, 2026-12-12)

- Pi 5 and main board are a pair: the main board is a HAT on the Pi, and both sit in the bay (Eric confirmed). This replaces the earlier "Pi stays in the screen pod" idea; the USB-to-SKR link disappears because the RP2040 is on the HAT.
- One chain from the main board through bin 1..9, each bin board with its sensors plugged in.
- Update after reading cad/sorter.py: the tray is 122 x 108 mm and the SKR Pico already uses a Pi-sized 58 x 49 mm pattern, so the Pi and the main board will not fit side by side on today's tray. They are separate boards joined by a short USB cable and a 4-wire PI LINK cable; the future iteration needs a new tray. See main_board/README.md.
- Main board v1 is built (Pico + 2 x TMC2209 in sockets, screw terminals for the existing 24 V / 6 V / 5 V supplies) with Gerbers in main_board/fab. Bin board v1 likewise in bin_board/fab. Cables are custom/Dupont as Eric allowed.
- Confirmed by Eric: option A, a tiny MCU on each bin board.
- Assumed unless Eric objects: the 6 V buck on the main board.
- Still to check: Pi 5 fit and cable access (USB, HDMI, network, power) in the bay, and the screen/display wiring that used to go through the pod.
- Software: option A needs a small bin-board firmware and a change in `hw.py` to talk to bin boards instead of the PCA9685, MCP23017 and TCA9548A.


## Update 2026-12-12: main board is now `main_board_v2` (Pi HAT)

The module-based `main_board/` is superseded by `main_board_v2/`: a 4-layer HAT-style board with the RP2040, two TMC2209s, and 5 A buck converters on it, assembled by PCBWay. It plugs onto the Pi's 40-pin header (I2C and ENUM come straight from the header; the RP2040 links to the Pi over the header UART). Older text above that mentions a PI LINK cable or an external 6 V converter is out of date.

> NOTE: main_board_v3 supersedes main_board_v2. v2 has 0.15 mm traces on all nets (unsafe for power); do not fab.
