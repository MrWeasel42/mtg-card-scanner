# Main board v1 (draft, future iteration)

Replaces the SKR Pico, the PCA9685 / MCP23017 / TCA9548A boards and most of the loose wiring. The Raspberry Pi Pico (running Klipper) and the two TMC2209 drivers plug into sockets, so nothing fine-pitch gets soldered. 120 x 64 mm (4.7 x 2.5 in), 2 layers.

Status: placed, autorouted (Freerouting 1.9.0), KiCad DRC clean (silkscreen-overlap and "library not configured" warnings only), Gerbers exported to `fab/`. NOT bench-tested. Order with **2 oz copper** (PCBWay option): the 24 V and 6 V traces are 1.5 to 2.5 mm wide.

Mechanical note (found in `cad/sorter.py`): today's electronics tray is 122 x 108 mm and the SKR Pico already uses its 58 x 49 mm mounting pattern, the same as a Pi 5. The tray has room for either the SKR or this board plus a Pi, not the Pi and this board side by side, and the bay is about 32 mm clear above the tray. A future iteration needs a new tray (or a longer bay). The Pi and this board are separate, joined by a short USB cable and a 4-wire cable.

## Plug-in parts

- **Raspberry Pi Pico** in the two 1x20 sockets, USB connector toward the left edge. Flash Klipper to it exactly like the SKR Pico (BOOTSEL + USB), then a normal USB cable to the Pi.
- **2 x BIGTREETECH TMC2209 V1.2** (StepStick format), the same drivers that ride on the SKR Pico. Socket A = feed motor (UART address 0), socket B = track motor (address 1). Pin order per BTT's manual. Plug each in with the EN/MS1 row on the row marked J1 (the row nearest the Pico). Check on the bench with the board unpowered that the pins line up before applying 24 V.

## Connectors

| Ref | What | Pins |
|---|---|---|
| J1 | 24 V in (PSU) | + / - |
| J2, J3, J4 | hood lights, sheen LED, bay fan | + (24 V) / switched - |
| J5 | 5 V in (for the hall sensors) | + / - |
| J6 | 6 V in (existing 24 V to 6 V module) | + / - |
| J7 | CHAIN OUT to bin board 1 (locking JST XH 8-pin) | 1,2 6 V; 3,4 GND; 5 SDA; 6 SCL; 7 ENUM; 8 spare |
| J8 | PI LINK | GND, SDA (Pi pin 3), SCL (Pi pin 5), ENUM (Pi GPIO17, pin 11) |
| J10, J11 | feed motor, track motor | coil A on pins 1-2, coil B on pins 3-4 (swap a pair or invert dir in Klipper if it runs backward) |
| J21, J22 | belt-home, card-clear sensors | +3.3 V, GND, signal |
| J23, J24 | tower-ID hall sensors | +5 V, GND, signal |

Signal inputs have 10 k pull-ups to 3.3 V and a 4.7 k series resistor to the Pico. The hall sensors are open-collector (A3144), as on the SKR.

## Pico pin map (new: the Pico does not break out GPIO 23-25 like the SKR Pico)

| Pico GPIO | Use |
|---|---|
| GP0 / GP1 | TMC2209 single-wire UART (TX through 1 k, RX direct, joined at PDN) |
| GP2 / GP3 / GP4 | feed: STEP / DIR / EN |
| GP5 / GP6 / GP7 | track: STEP / DIR / EN |
| GP8 | belt-home input |
| GP9 | card-clear input |
| GP10 / GP11 | hall 1 / hall 2 inputs |
| GP12 | hood lights (MOSFET gate) |
| GP13 | sheen LED |
| GP14 | bay fan |

Klipper sketch (needs the real values from the old printer.cfg; pins here are the new ones): `uart_pin: gpio1`, `tx_pin: gpio0`; feed `step_pin: gpio2`, `dir_pin: gpio3`, `enable_pin: !gpio4`, `uart_address: 0`; track `step_pin: gpio5`, `dir_pin: gpio6`, `enable_pin: !gpio7`, `uart_address: 1`; endstops `^!gpio8`, `^!gpio9`, hall pins `^!gpio10`, `^!gpio11`; outputs `gpio12`, `gpio13`, `gpio14`. (The old file's inversions carry over only if the sensors behave the same: check on the bench.)

## Power

- 24 V terminal feeds both driver VM pins, the three switched outputs, a 220 uF bulk cap and an SMBJ26A TVS. No fuse on the board: fuse the supply lead. A reversed 24 V connection will clamp through the TVS: do not wire it backwards.
- 6 V is not made here: the existing 24 V to 6 V module feeds J6, which goes straight to the chain connector on a 2.5 mm trace, 470 uF at the terminal. Five amps peak, mind the wire gauge and the XH connector rating.
- 5 V (hall sensors only) comes from the existing converter. The Pi is NOT powered through this board; it keeps its own USB-C supply.
- A later revision could swap the loose 24 V to 6 V and 5 V modules for plug-in regulator carriers (Pololu D36V50F6 / D36V50F5 are $35 each). I did not do it now because I could not verify their pin footprint.

## What I could not verify

- Mounting the BTT V1.2 module exactly 15.24 mm between its two pin rows (standard StepStick spacing; check against your modules).
- The AO3400A pin order (1 gate, 2 source, 3 drain, per the usual SOT-23 layout) and the KiCad pad-1-is-cathode convention for the diodes: check against the datasheets before ordering.
- Anything about the Pico's 3.3 V regulator supporting all of this. About 150 mA total is expected, well inside its 300 mA.

## Files

- `build.py` makes `main_board.kicad_pcb`; `../tools/route.sh main_board main_board` routes and checks it.
- `fab/main_board_gerbers.zip` for PCBWay, `fab/main_board_parts.csv` for sourcing.
