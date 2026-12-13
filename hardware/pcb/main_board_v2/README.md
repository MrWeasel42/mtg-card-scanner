# Main board v2 — Raspberry Pi HAT, fully assembled by PCBWay

One board that plugs onto the Pi's 40-pin header and replaces the SKR Pico, the PCA9685, the
MCP23017, the two TCA9548A muxes and the 3.3 V regulator for the *future* machine. **Nothing here
touches the machine you are building now.** Nothing has been ordered or bench-tested.

**Status:** designed, routed, DRC-checked in KiCad (0 unconnected, 0 clearance errors; only cosmetic silkscreen warnings remain). Never powered. Expect a respin or two — that is
the plan (see "Risk" below).

## What is on it

| Block | Parts |
|---|---|
| Brain | RP2040 (QFN-56) + W25Q32 flash + 12 MHz crystal, BOOTSEL and RESET buttons, SWD header, USB-C (flashing only) |
| Pi link | Plugs onto the Pi 40-pin header (socket on the underside). RP2040 talks to the Pi over the header UART (Pi GPIO14/15). I2C and ENUM go to the chain connector straight from the header |
| Steppers | 2 × TMC2209 (QFN-28), 0.11 Ω sense resistors, single-wire UART addresses 0 and 1, 100 µF bulk caps |
| Power | 24 V in → 5 V (LM22678-5.0, 5 A) and 6 V (LM22678-ADJ, 5 A), 5 V → 3.3 V (AMS1117), SMBJ26A surge diode, 220 µF input cap. The 5 V rail also feeds the Pi through header pins 2 and 4, so there is **one power input** |
| Outputs | 3 × AO3400A low-side switches with flyback diodes: LIGHTS, SHEEN, FAN (24 V) |
| Inputs | 4 × 3-pin sensor connectors: belt home, card clear (3.3 V) and hall 1/2 (5 V) |
| Chain | One 8-pin JST XH to bin board 1 (pins 1-2 +6 V, 3-4 GND, 5 SDA, 6 SCL, 7 ENUM, 8 spare) |

4-layer board, 150 × 115 mm. Layers: top, GND plane, signals, bottom. Pi mounting holes (M2.5)
match the Pi's 58 × 49 mm pattern; the board overhangs the Pi toward the left/top, away from the
USB/Ethernet ports.

## Connectors (all plug-in; no soldering by you)

| Ref | Label | What plugs in |
|---|---|---|
| J1 | 24V IN | Mean Well LRS-100-24 output (+ / −) |
| J2 / J3 / J4 | LIGHTS / SHEEN / FAN | 2-pin screw terminals: left = +24 V, right = switched − |
| J7 | CHAIN OUT | cable to bin board 1 |
| J10 / J11 | FEED / TRACK MOTOR | JST XH 4-pin: coil A = pins 1-2, coil B = pins 3-4 |
| J21 / J22 | BELT HOME / CARD CLEAR | JST XH 3-pin: +3.3 V, GND, signal |
| J23 / J24 | HALL 1 / HALL 2 | JST XH 3-pin: +5 V, GND, signal |
| J30 | SWD | spare debug header (CLK, GND, DIO) |
| J31 | USB-C | flash Klipper onto the RP2040 once; also a debug port |
| J40 | Pi socket | underside; board presses onto the Pi header |

## Pi setup (software side, for later)

- Enable the serial port: `raspi-config` → Interface → Serial: login shell **off**, hardware serial **on**.
- Klipper MCU: build for RP2040 with the UART-on-GPIO0/1 option, flash over USB-C the first time, then
  `[mcu] serial: /dev/ttyAMA0`, `baud: 250000`.
- TMC UART: `uart_pin: gpio17`, `tx_pin: gpio16`, addresses 0 (feed) and 1 (track), `sense_resistor: 0.110`.
- Pi 5 only: add `PSU_MAX_CURRENT=5000` to the EEPROM config so it stops complaining about the supply.

## RP2040 pin map

GP0 → Pi RXD, GP1 ← Pi TXD · GP2/3/4 feed STEP/DIR/EN · GP5/6/7 track STEP/DIR/EN · GP8 belt home ·
GP9 card clear · GP10/11 hall 1/2 · GP12 LIGHTS · GP13 SHEEN · GP14 FAN · GP15 status LED ·
GP16/17 TMC UART TX/RX.

## Risk — read before ordering

I could not download datasheets in my workspace. Everything below came from KiCad's symbol libraries
or web summaries, **not** from reading the datasheets side by side with the layout. Check each before
paying for boards:

1. **TMC2209 QFN-28 pin table, sense resistor (0.11 Ω) and VREF divider (≈2.5 V from 5VOUT).** Pin 25 is
   tied to GND; confirm that is allowed.
2. **RP2040 support circuit:** 1.1 V and 3.3 V decoupling, crystal load caps (15 pF) and the 1 kΩ on XOUT
   follow the usual Pico layout but were not diffed against the hardware design guide.
3. **LM22678:** 6 V feedback resistors (3.65 k / 1 k → about 5.98 V) and the 470 kΩ on EN are from the
   datasheet text; the 6.8 µH inductor needs ≥ 8 A saturation current — pick the exact part with PCBWay.
4. **Klipper UART option on the RP2040:** I believe GPIO0/1 is a supported serial pair; confirm in `make menuconfig`.
5. **Pi 5 backfeed:** powering the Pi through header pins 2/4 skips its input protection. Fine for a
   fixed machine, but check the Pi's current draw once built.
6. USB-C connector footprint leaves 0.19 mm between a pad and a hole — inside PCBWay's limit but flagged by KiCad's stricter 0.25 mm rule.
7. Known layout compromises: one 100 nF bypass cap was dropped (it could not be grounded), C3 has a via in its pad (ask PCBWay for resin-filled/tented vias or move it), and a few signal traces share the inner ground-plane layer, which slightly splits that plane. A cleaner respin would fix these.
8. The Pi socket is on the **bottom** side; PCBWay may assemble it by hand-soldering (through-hole).

Redesigning and re-ordering is expected. The files are cheap to change.

## Files

- `build.py` — generates the board (all connections are tables in this file)
- `main_board_v2_routed.kicad_pcb` — routed board, open in KiCad (the `.kicad_pro` next to it holds the design rules: 0.127 mm trace/space)
- `drc.txt` — KiCad design-rule report
- `fab/` — Gerbers + drill zip, BOM, pick-and-place (CPL)
