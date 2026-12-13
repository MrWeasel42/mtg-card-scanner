#!/usr/bin/env python3
"""MAIN BOARD v2 - everything on one board, assembled by PCBWay (KiCad 7 pcbnew API).

RP2040 + flash + crystal, 2 x TMC2209, 24V -> 6V (LM2596-ADJ) and 24V -> 5V (LM2596-5), 5V -> 3.3V LDO,
3 MOSFET outputs, 4 sensor inputs, motor/chain/Pi-link connectors. The tables below ARE the schematic.

Pin numbers: RP2040 / W25Q32 / LM2596 / AMS1117 / USB-C are read from KiCad's own symbols (see pin_table()).
TMC2209 QFN28 pins come from the Analog Devices datasheet table and agree with KiCad's TMC2208-LA symbol
for every shared pin (the 2209 adds SPREAD on pin 7 and STDBY on pin 20).
"""
import os, re, sys, math
import pcbnew
from pcbnew import FromMM as mm, VECTOR2I

FP = "/usr/share/kicad/footprints"
SYM = "/usr/share/kicad/symbols"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "main_board_v2.kicad_pcb")
W, H = 150.0, 115.0
PX, PY = 85.0, 40.0   # Raspberry Pi frame origin (Pi top-left corner) in board coords; Pi ports face +x
board = pcbnew.BOARD()

# ------------------------------------------------------------------ rules
ds = board.GetDesignSettings()
ds.SetCopperLayerCount(4)
ds.m_TrackMinWidth = mm(0.127)
ds.m_MinClearance = mm(0.127)
ds.m_ViasMinSize = mm(0.6)
ds.m_ViasMinAnnulus = mm(0.15)
ds.m_MinThroughDrill = mm(0.3)
ds.m_HoleClearance = mm(0.19)
ds.m_HoleToHoleMin = mm(0.25)
ns = ds.m_NetSettings
d = ns.m_DefaultNetClass
d.SetClearance(mm(0.127)); d.SetTrackWidth(mm(0.15)); d.SetViaDiameter(mm(0.5)); d.SetViaDrill(mm(0.3))

def netclass(name, width, clr, via, drill):
    nc = pcbnew.NETCLASS(name)
    nc.SetTrackWidth(mm(width)); nc.SetClearance(mm(clr)); nc.SetViaDiameter(mm(via)); nc.SetViaDrill(mm(drill))
    ns.m_NetClasses[name] = nc
netclass("P24", 1.2, 0.2, 0.8, 0.4)
netclass("P6", 2.0, 0.25, 1.0, 0.5)
netclass("P5", 1.5, 0.2, 0.8, 0.4)
netclass("LOAD", 1.0, 0.25, 0.8, 0.4)
netclass("MOT", 0.6, 0.2, 0.8, 0.4)
netclass("PWR3", 0.4, 0.2, 0.6, 0.3)
CLASS = {"+24V": "P24", "+6V": "P6", "+5V": "P5", "+3V3": "PWR3", "+1V1": "PWR3", "SW_+6V": "P24", "SW_+5V": "P24",
         "LOAD_LIGHTS": "LOAD", "LOAD_SHEEN": "LOAD", "LOAD_FAN": "LOAD"}
for t in "AB":
    for n in ("OA1", "OA2", "OB1", "OB2"):
        CLASS[f"{t}_{n}"] = "MOT"

nets = {}
def net(name):
    if name not in nets:
        n = pcbnew.NETINFO_ITEM(board, name)
        board.Add(n); nets[name] = n
    return nets[name]

# ------------------------------------------------------------------ KiCad symbol pin tables
def pin_table(lib, name):
    t = open(f"{SYM}/{lib}.kicad_sym").read()
    i = t.find(f'(symbol "{name}"')
    m = re.match(r'\(symbol "[^"]+" \(extends "([^"]+)"\)', t[i:i + 140])
    if m:
        return pin_table(lib, m.group(1))
    j = t.find('\n  (symbol "', i + 10)
    s = t[i:j if j > 0 else None]
    out = {}
    for m in re.finditer(r'\(pin \w+ \w+\s+\(at [^)]*\)\s+\(length [\d.]+\)\s+(?:hide\s+)?\(name "([^"]*)".*?\(number "([^"]+)"', s, re.S):
        out.setdefault(m.group(1), []).append(m.group(2))
    return out

# ------------------------------------------------------------------ helpers
refcount = {}
def nextref(prefix):
    refcount[prefix] = refcount.get(prefix, 0) + 1
    return f"{prefix}{refcount[prefix]}"

def fp(lib, name, ref, value, x, y, rot=0, flip=False):
    f = pcbnew.FootprintLoad(f"{FP}/{lib}.pretty", name)
    if f is None:
        sys.exit(f"missing footprint {lib}:{name}")
    f.SetReference(ref); f.SetValue(value)
    f.SetPosition(VECTOR2I(mm(x), mm(y)))
    f.SetOrientationDegrees(rot)
    board.Add(f)
    return f

def conn(f, pinmap):
    for p in f.Pads():
        n = p.GetNumber()
        if n in pinmap and pinmap[n]:
            p.SetNet(net(pinmap[n]))

def padxy(f, num):
    for p in f.Pads():
        if p.GetNumber() == str(num):
            return pcbnew.ToMM(p.GetPosition().x), pcbnew.ToMM(p.GetPosition().y)

def center(f):
    return pcbnew.ToMM(f.GetPosition().x), pcbnew.ToMM(f.GetPosition().y)

def two(prefix, lib, name, value, n1, n2, x, y, rot=0):
    f = fp(lib, name, nextref(prefix), value, x, y, rot)
    conn(f, {"1": n1, "2": n2})
    return f

def R(value, n1, n2, x, y, rot=0, size="0603"):
    return two("R", "Resistor_SMD", f"R_{size}_{'1608' if size == '0603' else '3216'}Metric", value, n1, n2, x, y, rot)

def C(value, n1, n2, x, y, rot=0, size="0603"):
    lib = {"0603": "C_0603_1608Metric", "0805": "C_0805_2012Metric", "0402": "C_0402_1005Metric"}[size]
    return two("C", "Capacitor_SMD", lib, value, n1, n2, x, y, rot)

def near(f, padnum, dist=2.2):
    """Position/rotation for a 2-pad part just outside chip pad `padnum`, axis along the outward direction."""
    px, py = padxy(f, padnum); cx, cy = center(f)
    dx, dy = px - cx, py - cy
    if abs(dx) >= abs(dy):
        return px + math.copysign(dist, dx), py, 0
    return px, py + math.copysign(dist, dy), 90

def bypass(f, padnum, value, rail, gnd="GND", dist=2.2, size="0603", off=0.0):
    x, y, rot = near(f, padnum, dist)
    if rot == 0: y += off
    else: x += off
    return C(value, rail, gnd, x, y, rot, size)

# ================================================================== RP2040 block (top-left)
U1 = fp("Package_DFN_QFN", "QFN-56-1EP_7x7mm_P0.4mm_EP3.2x3.2mm", "U1", "RP2040", 34, 28)
rp = pin_table("MCU_RaspberryPi", "RP2040")
gpio = {"GPIO0": "RP_TX", "GPIO1": "RP_RX", "GPIO16": "TMC_TX", "GPIO17": "TMC_RX", "GPIO2": "STEP_A", "GPIO3": "DIR_A", "GPIO4": "EN_A",
        "GPIO5": "STEP_B", "GPIO6": "DIR_B", "GPIO7": "EN_B", "GPIO8": "IN_BELT", "GPIO9": "IN_CARD",
        "GPIO10": "IN_HALL1", "GPIO11": "IN_HALL2", "GPIO12": "G_LIGHTS", "GPIO13": "G_SHEEN",
        "GPIO14": "G_FAN", "GPIO15": "LED_STATUS"}
rpnet = {"IOVDD": "+3V3", "DVDD": "+1V1", "VREG_IN": "+3V3", "VREG_VOUT": "+1V1", "USB_VDD": "+3V3",
         "ADC_AVDD": "+3V3", "TESTEN": "GND", "GND": "GND", "XIN": "XIN", "XOUT": "XOUT",
         "SWCLK": "SWCLK", "SWD": "SWDIO", "RUN": "RUN", "USB_DM": "RP_DM", "USB_DP": "RP_DP",
         "QSPI_SD3": "QSPI_SD3", "QSPI_SCLK": "QSPI_SCLK", "QSPI_SD0": "QSPI_SD0", "QSPI_SD2": "QSPI_SD2",
         "QSPI_SD1": "QSPI_SD1", "QSPI_SS": "QSPI_SS"}
rpnet.update(gpio)
pm = {}
for name, nums in rp.items():
    if name in rpnet:
        for n in nums:
            pm[n] = rpnet[name]
conn(U1, pm)
for dx, dy in ((-0.8, -0.8), (0.8, -0.8), (-0.8, 0.8), (0.8, 0.8)):
    v = pcbnew.PCB_VIA(board); v.SetPosition(VECTOR2I(mm(34 + dx), mm(28 + dy))); v.SetDrill(mm(0.3)); v.SetWidth(mm(0.6)); v.SetNet(net("GND")); board.Add(v)
# decoupling: one 100 nF at every IOVDD / DVDD pad, 1 uF on VREG_IN and VREG_VOUT
for n in rp["IOVDD"]:
    bypass(U1, n, "100nF", "+3V3")
for n in rp["DVDD"]:
    bypass(U1, n, "100nF", "+1V1")
bypass(U1, rp["VREG_IN"][0], "1uF", "+3V3", size="0603", dist=2.2, off=1.4)
bypass(U1, rp["VREG_VOUT"][0], "1uF", "+1V1", size="0603", dist=2.2, off=1.4)
bypass(U1, rp["ADC_AVDD"][0], "100nF", "+3V3", dist=2.2, off=-1.4)
bypass(U1, rp["USB_VDD"][0], "100nF", "+3V3", dist=2.2, off=-1.4)

# flash W25Q32JVSS, SOIC-8, above the chip (QSPI pins are on the top side)
U2 = fp("Package_SO", "SOIC-8_3.9x4.9mm_P1.27mm", "U2", "W25Q32JVSSIQ", 34, 11, 0)
fl = pin_table("Memory_Flash", "W25Q32JVSS")
conn(U2, {fl["~{CS}"][0]: "QSPI_SS", fl["DO(IO1)"][0]: "QSPI_SD1", fl["IO2"][0]: "QSPI_SD2", fl["GND"][0]: "GND",
          fl["DI(IO0)"][0]: "QSPI_SD0", fl["CLK"][0]: "QSPI_SCLK", fl["IO3"][0]: "QSPI_SD3", fl["VCC"][0]: "+3V3"})
C("100nF", "+3V3", "GND", 40.5, 11, 90)
R("10k", "+3V3", "QSPI_SS", 28, 8, 0)
# BOOTSEL: QSPI_SS -> 1k -> button -> GND
R("1k", "QSPI_SS", "BOOT_R", 22, 8, 0)
SW1 = fp("Button_Switch_SMD", "SW_SPST_B3U-1000P", "SW1", "BOOTSEL", 14, 8, 0)
conn(SW1, {"1": "BOOT_R", "2": "GND"})
# RESET
SW2 = fp("Button_Switch_SMD", "SW_SPST_B3U-1000P", "SW2", "RESET", 14, 17, 0)
conn(SW2, {"1": "RUN", "2": "GND"})
R("10k", "+3V3", "RUN", 22, 17, 0)

# crystal 12 MHz, 15 pF load caps, 1k series on XOUT (bottom side of the chip)
Y1 = fp("Crystal", "Crystal_SMD_3225-4Pin_3.2x2.5mm", "Y1", "12MHz 3225", 34, 42, 0)
conn(Y1, {"1": "XIN", "3": "XOUT_X", "2": "GND", "4": "GND"})
C("15pF", "XIN", "GND", 29.5, 44.5, 0)
C("15pF", "XOUT_X", "GND", 38.5, 44.5, 0)
R("1k", "XOUT", "XOUT_X", 38, 37, 0)

# SWD header
SWD = fp("Connector_PinHeader_2.54mm", "PinHeader_1x03_P2.54mm_Vertical", "J30", "SWD CLK GND DIO", 52, 36, 0)
conn(SWD, {"1": "SWCLK", "2": "GND", "3": "SWDIO"})

# USB-C (to the Pi): CC pull-downs, D+/D- through 27 ohm. VBUS is NOT used (the Pi powers nothing here).
USB = fp("Connector_USB", "USB_C_Receptacle_GCT_USB4105-xx-A_16P_TopMnt_Horizontal", "J31", "USB-C to Pi", 6, 32, 270)
conn(USB, {"A1": "GND", "B1": "GND", "A12": "GND", "B12": "GND", "S1": "GND",
           "A4": "VBUS", "B4": "VBUS", "A9": "VBUS", "B9": "VBUS",
           "A5": "CC1", "B5": "CC2", "A6": "USB_DP", "B6": "USB_DP", "A7": "USB_DM", "B7": "USB_DM"})
R("5.1k", "CC1", "GND", 14, 24, 90)
R("5.1k", "CC2", "GND", 16.5, 24, 90)
R("27R", "USB_DP", "RP_DP", 20, 30, 0)
R("27R", "USB_DM", "RP_DM", 20, 33, 0)

# status LEDs
D30 = fp("LED_SMD", "LED_0603_1608Metric", "D30", "3V3 power (green)", 56, 6, 0); conn(D30, {"1": "GND", "2": "LED_PWR"})
R("1k", "+3V3", "LED_PWR", 59.5, 6, 0)
D31 = fp("LED_SMD", "LED_0603_1608Metric", "D31", "status (green)", 56, 10, 0); conn(D31, {"1": "GND", "2": "LED_ST"})
R("1k", "LED_STATUS", "LED_ST", 59.5, 10, 0)

# ================================================================== 3.3 V LDO from 5 V (top middle)
U12 = fp("Package_TO_SOT_SMD", "SOT-223-3_TabPin2", "U12", "AMS1117-3.3", 72, 12, 0)
conn(U12, {"1": "GND", "2": "+3V3", "3": "+5V"})
C("10uF 16V", "+5V", "GND", 72, 6, 0, "0805")
fpc = fp("Capacitor_Tantalum_SMD", "CP_EIA-3528-21_Kemet-B", "C20", "22uF 16V tantalum", 80, 14, 90)
conn(fpc, {"1": "+3V3", "2": "GND"})

# ================================================================== TMC2209 drivers (bottom-left)
TMC = {"OB2": "1", "ENN": "2", "GND3": "3", "CPO": "4", "CPI": "5", "VCP": "6", "SPREAD": "7", "5VOUT": "8",
       "MS1": "9", "MS2": "10", "DIAG": "11", "INDEX": "12", "CLK": "13", "PDN": "14", "VCCIO": "15", "STEP": "16",
       "VREF": "17", "GND18": "18", "DIR": "19", "STDBY": "20", "OA2": "21", "VS22": "22", "BRA": "23",
       "OA1": "24", "NC25": "25", "OB1": "26", "BRB": "27", "VS28": "28", "EP": "29"}

def tmc(t, x, y, ms1):
    U = fp("Package_DFN_QFN", "QFN-28-1EP_5x5mm_P0.5mm_EP3.35x3.35mm", f"U2{0 if t == 'A' else 1}", "TMC2209-LA", x, y, 0)
    m = {TMC["OB2"]: f"{t}_OB2", TMC["ENN"]: f"EN_{t}", TMC["GND3"]: "GND", TMC["CPO"]: f"CPO_{t}", TMC["CPI"]: f"CPI_{t}",
         TMC["VCP"]: f"VCP_{t}", TMC["SPREAD"]: "GND", TMC["5VOUT"]: f"V5_{t}", TMC["MS1"]: ms1, TMC["MS2"]: "GND",
         TMC["CLK"]: "GND", TMC["PDN"]: "PDN", TMC["VCCIO"]: "+3V3", TMC["STEP"]: f"STEP_{t}", TMC["VREF"]: f"VREF_{t}",
         TMC["GND18"]: "GND", TMC["DIR"]: f"DIR_{t}", TMC["STDBY"]: "GND", TMC["OA2"]: f"{t}_OA2",
         TMC["VS22"]: "+24V", TMC["BRA"]: f"BRA_{t}", TMC["OA1"]: f"{t}_OA1", TMC["NC25"]: "GND",
         TMC["OB1"]: f"{t}_OB1", TMC["BRB"]: f"BRB_{t}", TMC["VS28"]: "+24V", TMC["EP"]: "GND"}
    conn(U, m)
    # sense resistors 0.11 ohm 1206 (RSA on BRA, RSB on BRB)
    for pad, nm in ((TMC["BRA"], f"BRA_{t}"), (TMC["BRB"], f"BRB_{t}")):
        px, py, rot = near(U, pad, 3.0)
        R("0.11R 1%", nm, "GND", px, py, rot, "1206")
    # charge pump + 5VOUT + VREF + VCC_IO + VS filtering
    px, py, rot = near(U, TMC["CPO"], 2.4)
    C("22nF 50V", f"CPI_{t}", f"CPO_{t}", px, py, rot)
    px, py, rot = near(U, TMC["VCP"], 2.4)
    C("100nF 50V", f"VCP_{t}", "+24V", px, py, rot)
    px, py, rot = near(U, TMC["5VOUT"], 2.4)
    C("2.2uF", f"V5_{t}", "GND", px, py, rot)
    px, py, rot = near(U, TMC["VCCIO"], 2.4)
    C("100nF", "+3V3", "GND", px, py, rot)
    R("10k", f"V5_{t}", f"VREF_{t}", x - 8, y - 6, 0)
    R("10k", f"VREF_{t}", "GND", x - 8, y - 3.5, 0)
    C("100nF", f"VREF_{t}", "GND", x - 8, y - 9, 0)
    for pad in (TMC["VS22"], TMC["VS28"]):
        px, py, rot = near(U, pad, 2.4)
        C("100nF 50V", "+24V", "GND", px, py, rot)
    R("10k", "+3V3", f"EN_{t}", x + 8, y - 6, 0)
    bulk = fp("Capacitor_SMD", "CP_Elec_8x10", nextref("C"), "100uF 35V", x + 14, y + 2, 0)
    conn(bulk, {"1": "+24V", "2": "GND"})
    return U

tmc("A", 26, 64, "GND")      # address 0
tmc("B", 26, 88, "+3V3")     # address 1 (MS1 high)
R("1k", "TMC_TX", "PDN", 42, 76, 90)
# TMC_RX is the same wire as PDN: link it through a 0R so the schematic stays explicit
R("0R", "TMC_RX", "PDN", 45, 76, 90)

# motor connectors (bottom edge)
MA = fp("Connector_JST", "JST_XH_B4B-XH-A_1x04_P2.50mm_Vertical", "J10", "FEED MOTOR", 8, 110, 0)
conn(MA, {"1": "A_OA1", "2": "A_OA2", "3": "A_OB1", "4": "A_OB2"})
MB = fp("Connector_JST", "JST_XH_B4B-XH-A_1x04_P2.50mm_Vertical", "J11", "TRACK MOTOR", 30, 110, 0)
conn(MB, {"1": "B_OA1", "2": "B_OA2", "3": "B_OB1", "4": "B_OB2"})

# ================================================================== power input + bucks
T24 = fp("TerminalBlock", "TerminalBlock_bornier-2_P5.08mm", "J1", "24V IN", 136, 60, 0)
conn(T24, {"1": "+24V", "2": "GND"})
fp_tvs = fp("Diode_SMD", "D_SMB", "D1", "SMBJ26A TVS", 120, 62, 0); conn(fp_tvs, {"1": "+24V", "2": "GND"})
cin = fp("Capacitor_SMD", "CP_Elec_10x10.5", "C1", "220uF 35V", 104, 62, 0); conn(cin, {"1": "+24V", "2": "GND"})

def buck(tag, x, y, out, adj, rtop=None):
    """LM22678 5A buck. Pins from KiCad symbol: 1 SW 2 VIN 3 BOOT 4 GND 5 NC 6 FB 7 EN 8(EP) GND. 500 kHz."""
    U = fp("Package_TO_SOT_SMD", "TO-263-7_TabPin8", f"U{tag}", "LM22678TJ-ADJ" if adj else "LM22678TJ-5.0", x, y, 0)
    sw, boot, fb = f"SW_{out}", f"BOOT_{out}", (f"FB_{out}" if adj else out)
    conn(U, {"1": sw, "2": "+24V", "3": boot, "4": "GND", "5": "", "6": fb, "7": f"EN_{out}", "8": "GND"})
    C("10nF", boot, sw, x - 9, y - 8, 0)                                  # BOOT cap
    R("470k", "+24V", f"EN_{out}", x - 9, y - 11, 0)                    # EN via 470k (6 V max pin, internal zener)
    for k in (0, 1):
        C("10uF 50V", "+24V", "GND", x - 14 + 5.5 * k, y - 14, 0, "0805")
    L = fp("Inductor_SMD", "L_Bourns_SRP1245A", nextref("L"), "6.8uH Isat>=8A shielded", x + 14, y + 1, 0); conn(L, {"1": sw, "2": out})
    D = fp("Diode_SMD", "D_SMC", nextref("D"), "SK56 60V 5A Schottky", x + 3, y + 12, 90); conn(D, {"1": "GND", "2": sw})
    co = fp("Capacitor_SMD", "CP_Elec_8x10", nextref("C"), "220uF 16V low-ESR", x + 28, y + 1, 0); conn(co, {"1": out, "2": "GND"})
    C("22uF 16V", out, "GND", x + 28, y - 8, 0, "0805")
    if adj:
        R(rtop, out, fb, x + 8, y - 12, 0)
        R("1k 1%", fb, "GND", x + 12, y - 12, 0)
    return U
buck("10", 62, 58, "+6V", True, "3.65k 1%")
buck("11", 62, 84, "+5V", False)

# ================================================================== output MOSFETs + terminals (bottom right)
loads = [("LIGHTS", "LOAD_LIGHTS", "G_LIGHTS"), ("SHEEN", "LOAD_SHEEN", "G_SHEEN"), ("FAN", "LOAD_FAN", "G_FAN")]
for i, (nm, lnet, gnet) in enumerate(loads, 1):
    x = 100 + 14 * (i - 1)
    T = fp("TerminalBlock", "TerminalBlock_bornier-2_P5.08mm", f"J{1 + i}", nm, x, 108, 0)
    conn(T, {"1": "+24V", "2": lnet})
    Q = fp("Package_TO_SOT_SMD", "SOT-23", f"Q{i}", "AO3400A", x + 2, 98, 0)
    conn(Q, {"1": f"GATE{i}", "2": "GND", "3": lnet})
    R("100R", gnet, f"GATE{i}", x - 1, 94, 0)
    R("100k", f"GATE{i}", "GND", x + 3, 94, 0)
    Df = fp("Diode_SMD", "D_SMA", f"D{1 + i}", "SS34 flyback", x + 4, 88, 0); conn(Df, {"1": "+24V", "2": lnet})

# ================================================================== sensor inputs + chain (top strip)
for i, (nm, gp, vcc, x) in enumerate([("BELT HOME", "IN_BELT", "+3V3", 92.0), ("CARD CLEAR", "IN_CARD", "+3V3", 104.0),
                                      ("HALL 1", "IN_HALL1", "+5V", 116.0), ("HALL 2", "IN_HALL2", "+5V", 128.0)], 1):
    J = fp("Connector_JST", "JST_XH_B3B-XH-A_1x03_P2.50mm_Vertical", f"J{20 + i}", nm, x, 5, 0)
    conn(J, {"1": vcc, "2": "GND", "3": f"SIG{i}"})
    R("10k", "+3V3", f"SIG{i}", x + 1, 13, 0)
    R("4.7k", f"SIG{i}", gp, x + 4, 13, 0)
CH = fp("Connector_JST", "JST_XH_B8B-XH-A_1x08_P2.50mm_Vertical", "J7", "CHAIN OUT", 96, 28, 0)
conn(CH, {"1": "+6V", "2": "+6V", "3": "GND", "4": "GND", "5": "SDA", "6": "SCL", "7": "ENUM", "8": ""})
c6 = fp("Capacitor_SMD", "CP_Elec_8x10", "C30", "100uF 16V", 128, 28, 0); conn(c6, {"1": "+6V", "2": "GND"})

# ================================================================== Raspberry Pi 40-pin socket (underside) + mounting
# Header body sits on the bottom of this board; its pads are matched to Pi pin numbers by physical position.
HX, HY = PX + 32.5, PY + 3.5
HDR = fp("Connector_PinSocket_2.54mm", "PinSocket_2x20_P2.54mm_Vertical", "J40", "Pi GPIO 2x20 socket (bottom side)", HX, HY, 90)
_xs = [pcbnew.ToMM(p.GetPosition().x) for p in HDR.Pads()]; _ys = [pcbnew.ToMM(p.GetPosition().y) for p in HDR.Pads()]
HDR.SetPosition(VECTOR2I(mm(HX + (HX - (min(_xs) + max(_xs)) / 2) ), mm(HY + (HY - (min(_ys) + max(_ys)) / 2))))
pi_nets = {2: "+5V", 4: "+5V", 3: "SDA", 5: "SCL", 7: "ENUM", 8: "RP_RX", 10: "RP_TX"}
for g in (6, 9, 14, 20, 25, 30, 34, 39):
    pi_nets[g] = "GND"
for p in HDR.Pads():
    px, py = center_of = pcbnew.ToMM(p.GetPosition().x), pcbnew.ToMM(p.GetPosition().y)
    col = round((px - HX) / 2.54 + 9.5)
    row_inner = py > HY            # odd pins on the inner row (toward board center)
    pin = col * 2 + (1 if row_inner else 2)
    p.SetNumber(str(pin))
    if pin in pi_nets:
        p.SetNet(net(pi_nets[pin]))
for i, (x, y) in enumerate([(PX + 3.5, PY + 3.5), (PX + 61.5, PY + 3.5), (PX + 3.5, PY + 52.5), (PX + 61.5, PY + 52.5)], 1):
    fp("MountingHole", "MountingHole_2.7mm_M2.5_Pad", f"H{i}", "Pi M2.5", x, y, 0)
for i, (x, y) in enumerate([(4, 4), (4, 100), (50, 4)], 5):
    fp("MountingHole", "MountingHole_3.2mm_M3", f"H{i}", "M3", x, y, 0)

# ------------------------------------------------------------------ outline + silkscreen
def edge(x1, y1, x2, y2):
    s = pcbnew.PCB_SHAPE(board)
    s.SetShape(pcbnew.SHAPE_T_SEGMENT); s.SetLayer(pcbnew.Edge_Cuts)
    s.SetStart(VECTOR2I(mm(x1), mm(y1))); s.SetEnd(VECTOR2I(mm(x2), mm(y2))); s.SetWidth(mm(0.1))
    board.Add(s)
for a, b in [((0, 0), (W, 0)), ((W, 0), (W, H)), ((W, H), (0, H)), ((0, H), (0, 0))]:
    edge(*a, *b)

def label(text, x, y, size=0.9):
    t = pcbnew.PCB_TEXT(board)
    t.SetText(text); t.SetPosition(VECTOR2I(mm(x), mm(y)))
    t.SetLayer(pcbnew.F_SilkS); t.SetTextSize(VECTOR2I(mm(size), mm(size))); t.SetTextThickness(mm(0.15))
    board.Add(t)
label("MTG MAIN BOARD v2 (Pi HAT)", 50, 112.5, 1.0)
label("FEED MOTOR: coil A pins 1-2, coil B pins 3-4", 6, 105.5, 0.8)
label("TRACK MOTOR", 28, 105.5, 0.8)
label("24V IN + / -", 130, 54, 0.8)
label("LIGHTS  SHEEN  FAN (+ / switched -)", 98, 112.5, 0.8)
label("CHAIN OUT to bin 1", 96, 22.5, 0.8)
label("INPUTS +V GND SIG", 92, 1.5, 0.8)
label("PI GPIO SOCKET UNDERSIDE", 100, 37, 0.8)
label("USB-C to Pi", 10, 38, 0.8)

for nm, cls in CLASS.items():
    net(nm).SetNetClass(ns.m_NetClasses[cls])
board.BuildListOfNets()

# ------------------------------------------------------------------ pours
def pour(layer, netname, pts, prio=0):
    z = pcbnew.ZONE(board)
    z.SetLayer(layer); z.SetNet(net(netname)); z.SetMinThickness(mm(0.2)); z.SetLocalClearance(mm(0.3))
    z.SetPadConnection(pcbnew.ZONE_CONNECTION_FULL if netname == "GND" else pcbnew.ZONE_CONNECTION_THERMAL)
    z.SetIslandRemovalMode(pcbnew.ISLAND_REMOVAL_MODE_ALWAYS)
    z.SetAssignedPriority(prio)
    ol = z.Outline(); ol.NewOutline()
    for (x, y) in pts:
        ol.Append(mm(x), mm(y))
    board.Add(z)
    return z
full = [(0.55, 0.55), (W - 0.55, 0.55), (W - 0.55, H - 0.55), (0.55, H - 0.55)]
pour(pcbnew.F_Cu, "GND", full)
pour(pcbnew.B_Cu, "GND", full)
pour(pcbnew.In1_Cu, "GND", full)

# ------------------------------------------------------------------ legalize small passives (push apart, keep near origin)
def bbox(f):
    cy = f.GetCourtyard(pcbnew.F_Cu if f.GetLayer() == pcbnew.F_Cu else pcbnew.B_Cu)
    b = cy.BBox() if cy.OutlineCount() else f.GetBoundingBox(False, False)
    return pcbnew.ToMM(b.GetLeft()), pcbnew.ToMM(b.GetTop()), pcbnew.ToMM(b.GetRight()), pcbnew.ToMM(b.GetBottom())
def is_small(f):
    return re.match(r"[CR]\d+$", f.GetReference()) and "Elec" not in str(f.GetFPID().GetLibItemName()) and "CP_" not in str(f.GetFPID().GetLibItemName())
fps = list(board.GetFootprints())
fixed = [(f, bbox(f)) for f in fps if not is_small(f)]
placed = []          # bboxes of small parts already settled
cands = sorted(((dx * 0.4, dy * 0.4) for dx in range(-35, 36) for dy in range(-35, 36)), key=lambda d: d[0] ** 2 + d[1] ** 2)
G = 0.2
def free(bb):
    if bb[0] < 1 or bb[1] < 1 or bb[2] > W - 1 or bb[3] > H - 1: return False
    for _, o in fixed:
        if min(bb[2], o[2]) - max(bb[0], o[0]) + G > 0 and min(bb[3], o[3]) - max(bb[1], o[1]) + G > 0: return False
    for o in placed:
        if min(bb[2], o[2]) - max(bb[0], o[0]) + G > 0 and min(bb[3], o[3]) - max(bb[1], o[1]) + G > 0: return False
    return True
nmove = 0
for f in fps:
    if not is_small(f): continue
    b0 = bbox(f)
    for dx, dy in cands:
        bb = (b0[0] + dx, b0[1] + dy, b0[2] + dx, b0[3] + dy)
        if free(bb):
            if dx or dy:
                p = f.GetPosition(); f.SetPosition(VECTOR2I(p.x + mm(dx), p.y + mm(dy))); nmove += 1
            placed.append(bb); break
    else:
        print("could not place", f.GetReference())
print("legalizer moved", nmove, "parts")

# pre-routed GND stubs for QFN pins that the autorouter can't reach (TESTEN on the RP2040, unused pin 25 on the TMC2209s)
def gnd_stub(f, pad, dx, dy):
    px, py = padxy(f, pad)
    v = pcbnew.PCB_VIA(board); v.SetPosition(VECTOR2I(mm(px + dx), mm(py + dy))); v.SetDrill(mm(0.3)); v.SetWidth(mm(0.6)); v.SetNet(net("GND")); board.Add(v)
    t = pcbnew.PCB_TRACK(board); t.SetStart(VECTOR2I(mm(px), mm(py))); t.SetEnd(VECTOR2I(mm(px + dx), mm(py + dy))); t.SetWidth(mm(0.2)); t.SetLayer(pcbnew.F_Cu); t.SetNet(net("GND")); board.Add(t)
for f in board.GetFootprints():
    if f.GetReference() == "U1":
        px, py = padxy(f, 19)     # TESTEN -> straight into the exposed ground pad
        t = pcbnew.PCB_TRACK(board); t.SetStart(VECTOR2I(mm(px), mm(py))); t.SetEnd(VECTOR2I(mm(px), mm(py - 2.0))); t.SetWidth(mm(0.2)); t.SetLayer(pcbnew.F_Cu); t.SetNet(net("GND")); board.Add(t)
    if f.GetReference() in ("U20", "U21"): gnd_stub(f, 25, 0, -1.4)

# unique references (explicit and auto-numbered refs can collide)
import collections
seen, used = set(), collections.defaultdict(int)
for f in board.GetFootprints():
    m = re.match(r"([A-Za-z]+)(\d+)$", f.GetReference())
    if m: used[m.group(1)] = max(used[m.group(1)], int(m.group(2)))
for f in board.GetFootprints():
    r = f.GetReference()
    if r in seen:
        p = re.match(r"([A-Za-z]+)", r).group(1)
        used[p] += 1
        f.SetReference(f"{p}{used[p]}")
    seen.add(f.GetReference())
pcbnew.SaveBoard(OUT, board)
print("wrote", OUT, "footprints:", len(board.GetFootprints()))
