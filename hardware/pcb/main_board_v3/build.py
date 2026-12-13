#!/usr/bin/env python3
"""MAIN BOARD v3 (compact) - everything on one board, assembled by PCBWay (KiCad 7 pcbnew API).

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
OUT = os.environ.get("OUTP") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "main_board_v3.kicad_pcb")
W = float(os.environ.get("BW", 84)); H = float(os.environ.get("BH", 94))
PXF, PYF = W - 65, 3.5   # FINAL Pi frame origin: HAT sits OVER the Pi (all 4 M2.5 holes), right edge stops at Pi x=65 so USB/Ethernet stay open
BW0, BH0 = 84.0, 94.0            # baseline frame the layout below is written in; compact() squeezes it into W x H
PX, PY = BW0 - 65, 3.5
GRP, CURG = {}, ["misc"]
def G(name): CURG[0] = name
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
    GRP[f.m_Uuid.AsString()] = CURG[0]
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


# ------------------------------------------------------------------ placement helpers (v3: place by courtyard corner)
def cbox(f):
    f.BuildCourtyardCaches()
    cy = f.GetCourtyard(pcbnew.F_Cu if f.GetLayer() == pcbnew.F_Cu else pcbnew.B_Cu)
    b = cy.BBox() if cy.OutlineCount() else f.GetBoundingBox(False, False)
    return pcbnew.ToMM(b.GetLeft()), pcbnew.ToMM(b.GetTop()), pcbnew.ToMM(b.GetRight()), pcbnew.ToMM(b.GetBottom())

def put(f, x0, y0, rot=0):
    f.SetOrientationDegrees(rot)
    l, t, r, b = cbox(f)
    f.Move(VECTOR2I(mm(x0 - l), mm(y0 - t)))
    return f

def big(lib, name, ref, value, x0, y0, rot=0, nets=None):
    f = fp(lib, name, ref, value, 0, 0, 0)
    put(f, x0, y0, rot)
    if nets: conn(f, nets)
    return f

# ================================================================== RP2040 block (left column, top)
G("RP")
RX, RY = 22.0, 31.0
U1 = fp("Package_DFN_QFN", "QFN-56-1EP_7x7mm_P0.4mm_EP3.2x3.2mm", "U1", "RP2040", RX, RY)
rp = pin_table("MCU_RaspberryPi", "RP2040")
gpio = {"GPIO0": "RP_TX", "GPIO1": "RP_RX", "GPIO16": "TMC_TX", "GPIO17": "TMC_RX", "GPIO2": "STEP_A", "GPIO3": "DIR_A", "GPIO4": "EN_A",
        "GPIO5": "STEP_B", "GPIO6": "DIR_B", "GPIO7": "EN_B", "GPIO8": "IN_BELT", "GPIO9": "IN_CARD",
        "GPIO10": "IN_HALL1", "GPIO11": "IN_HALL2", "GPIO12": "G_LIGHTS", "GPIO13": "G_SHEEN",
        "GPIO14": "G_FAN", "GPIO15": "LED_STATUS", "GPIO18": "FAN_PWM_G", "GPIO19": "FAN_TACH_G"}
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
    v = pcbnew.PCB_VIA(board); v.SetPosition(VECTOR2I(mm(RX + dx), mm(RY + dy))); v.SetDrill(mm(0.3)); v.SetWidth(mm(0.6)); v.SetNet(net("GND")); board.Add(v)
for n in rp["IOVDD"]:
    bypass(U1, n, "100nF", "+3V3", dist=3.4)
for n in rp["DVDD"]:
    bypass(U1, n, "100nF", "+1V1", dist=3.4)
bypass(U1, rp["VREG_IN"][0], "1uF", "+3V3", size="0603", dist=2.2, off=1.4)
bypass(U1, rp["VREG_VOUT"][0], "1uF", "+1V1", size="0603", dist=2.2, off=1.4)
bypass(U1, rp["ADC_AVDD"][0], "100nF", "+3V3", dist=2.2, off=-1.4)
bypass(U1, rp["USB_VDD"][0], "100nF", "+3V3", dist=2.2, off=-1.4)

G("FLASH")
FX, FY = RX, RY - 8.6
U2 = fp("Package_SO", "SOIC-8_3.9x4.9mm_P1.27mm", "U2", "W25Q32JVSSIQ", FX, FY, 0)
fl = pin_table("Memory_Flash", "W25Q32JVSS")
conn(U2, {fl["~{CS}"][0]: "QSPI_SS", fl["DO(IO1)"][0]: "QSPI_SD1", fl["IO2"][0]: "QSPI_SD2", fl["GND"][0]: "GND",
          fl["DI(IO0)"][0]: "QSPI_SD0", fl["CLK"][0]: "QSPI_SCLK", fl["IO3"][0]: "QSPI_SD3", fl["VCC"][0]: "+3V3"})
C("100nF", "+3V3", "GND", FX + 6.0, FY, 90)
R("10k", "+3V3", "QSPI_SS", FX - 6, FY - 3.2, 0)
G("BOOT")
R("1k", "QSPI_SS", "BOOT_R", FX - 11, FY - 3.2, 0)
SW1 = fp("Button_Switch_SMD", "SW_SPST_B3U-1000P", "SW1", "BOOTSEL", FX - 16.5, FY - 3.2, 0)
conn(SW1, {"1": "BOOT_R", "2": "GND"})
G("RST")
SW2 = fp("Button_Switch_SMD", "SW_SPST_B3U-1000P", "SW2", "RESET", FX - 16.5, FY + 2.0, 0)
conn(SW2, {"1": "RUN", "2": "GND"})
R("10k", "+3V3", "RUN", FX - 11, FY + 2.0, 0)

G("XTAL")
Y1 = fp("Crystal", "Crystal_SMD_3225-4Pin_3.2x2.5mm", "Y1", "12MHz 3225", RX, RY + 12, 0)
conn(Y1, {"1": "XIN", "3": "XOUT_X", "2": "GND", "4": "GND"})
C("15pF", "XIN", "GND", RX - 4.5, RY + 14.5, 0)
C("15pF", "XOUT_X", "GND", RX + 4.5, RY + 14.5, 0)
R("1k", "XOUT", "XOUT_X", RX + 4, RY + 9, 0)

G("SWD")
SWD = big("Connector_PinHeader_2.54mm", "PinHeader_1x03_P2.54mm_Vertical", "J30", "SWD CLK GND DIO", 34.5, 37.0, 0, {"1": "SWCLK", "2": "GND", "3": "SWDIO"})

G("USB")
USB = fp("Connector_USB", "USB_C_Receptacle_GCT_USB4105-xx-A_16P_TopMnt_Horizontal", "J31", "USB-C to Pi", 0, 0, 0)
put(USB, 0.8, 29.5, 270)
conn(USB, {"A1": "GND", "B1": "GND", "A12": "GND", "B12": "GND", "S1": "GND",
           "A4": "VBUS", "B4": "VBUS", "A9": "VBUS", "B9": "VBUS",
           "A5": "CC1", "B5": "CC2", "A6": "USB_DP", "B6": "USB_DP", "A7": "USB_DM", "B7": "USB_DM"})
R("5.1k", "CC1", "GND", 13, 26, 90)
R("5.1k", "CC2", "GND", 15.5, 26, 90)
R("27R", "USB_DP", "RP_DP", 13.5, 31, 0)
R("27R", "USB_DM", "RP_DM", 13.5, 34, 0)

G("LED")
D30 = fp("LED_SMD", "LED_0603_1608Metric", "D30", "3V3 power (green)", 31, 19, 0); conn(D30, {"1": "GND", "2": "LED_PWR"})
R("1k", "+3V3", "LED_PWR", 34.5, 19, 0)
D31 = fp("LED_SMD", "LED_0603_1608Metric", "D31", "status (green)", 31, 22.5, 0); conn(D31, {"1": "GND", "2": "LED_ST"})
R("1k", "LED_STATUS", "LED_ST", 34.5, 22.5, 0)

# ================================================================== 3.3 V LDO (top of the right area)
G("LDO")
U12 = fp("Package_TO_SOT_SMD", "SOT-223-3_TabPin2", "U12", "AMS1117-3.3", 45, 19, 0)
conn(U12, {"1": "GND", "2": "+3V3", "3": "+5V"})
C("10uF 16V", "+5V", "GND", 45, 13.8, 0, "0805")
fpc = fp("Capacitor_Tantalum_SMD", "CP_EIA-3528-21_Kemet-B", "C20", "22uF 16V tantalum", 53.5, 19, 90)
conn(fpc, {"1": "+3V3", "2": "GND"})

# ================================================================== TMC2209 drivers (left column, bottom)
TMC = {"OB2": "1", "ENN": "2", "GND3": "3", "CPO": "4", "CPI": "5", "VCP": "6", "SPREAD": "7", "5VOUT": "8",
       "MS1": "9", "MS2": "10", "DIAG": "11", "INDEX": "12", "CLK": "13", "PDN": "14", "VCCIO": "15", "STEP": "16",
       "VREF": "17", "GND18": "18", "DIR": "19", "STDBY": "20", "OA2": "21", "VS22": "22", "BRA": "23",
       "OA1": "24", "NC25": "25", "OB1": "26", "BRB": "27", "VS28": "28", "EP": "29"}

def tmc(t, x, y, ms1):
    G("TMC" + t)
    U = fp("Package_DFN_QFN", "QFN-28-1EP_5x5mm_P0.5mm_EP3.35x3.35mm", f"U2{0 if t == 'A' else 1}", "TMC2209-LA", x, y, int(os.environ.get("TROT", 0)))
    m = {TMC["OB2"]: f"{t}_OB2", TMC["ENN"]: f"EN_{t}", TMC["GND3"]: "GND", TMC["CPO"]: f"CPO_{t}", TMC["CPI"]: f"CPI_{t}",
         TMC["VCP"]: f"VCP_{t}", TMC["SPREAD"]: "GND", TMC["5VOUT"]: f"V5_{t}", TMC["MS1"]: ms1, TMC["MS2"]: "GND",
         TMC["CLK"]: "GND", TMC["PDN"]: "PDN", TMC["VCCIO"]: "+3V3", TMC["STEP"]: f"STEP_{t}", TMC["VREF"]: f"VREF_{t}",
         TMC["GND18"]: "GND", TMC["DIR"]: f"DIR_{t}", TMC["STDBY"]: "GND", TMC["OA2"]: f"{t}_OA2",
         TMC["VS22"]: "+24V", TMC["BRA"]: f"BRA_{t}", TMC["OA1"]: f"{t}_OA1", TMC["NC25"]: "GND",
         TMC["OB1"]: f"{t}_OB1", TMC["BRB"]: f"BRB_{t}", TMC["VS28"]: "+24V", TMC["EP"]: "GND"}
    conn(U, m)
    for pad, nm in ((TMC["BRA"], f"BRA_{t}"), (TMC["BRB"], f"BRB_{t}")):
        px, py, rot = near(U, pad, float(os.environ.get("SD", 3.0)))
        px += float(os.environ.get("SDX", 0)) * (1 if pad == TMC["BRA"] else -1)
        R("0.11R 1%", nm, "GND", px, py, rot, "1206")
    px, py, rot = near(U, TMC["CPO"], 2.4)
    C("22nF 50V", f"CPI_{t}", f"CPO_{t}", px, py, rot)
    px, py, rot = near(U, TMC["VCP"], 2.4)
    C("100nF 50V", f"VCP_{t}", "+24V", px, py, rot)
    px, py, rot = near(U, TMC["5VOUT"], 2.4)
    C("2.2uF", f"V5_{t}", "GND", px, py, rot)
    px, py, rot = near(U, TMC["VCCIO"], 2.4)
    C("100nF", "+3V3", "GND", px, py, rot)
    G("VREF" + t)
    R("10k", f"V5_{t}", f"VREF_{t}", x - 8, y - 6, 0)
    R("10k", f"VREF_{t}", "GND", x - 8, y - 3.5, 0)
    C("100nF", f"VREF_{t}", "GND", x - 8, y - 9, 0)
    for pad in (TMC["VS22"], TMC["VS28"]):
        px, py, rot = near(U, pad, 2.4)
        px += float(os.environ.get("CDX", 0)) * (1 if pad == TMC["VS22"] else -1)
        C("100nF 50V", "+24V", "GND", px, py, rot)
    R("10k", "+3V3", f"EN_{t}", x + 8, y - 6, 0)
    return U

TAx, TAy, TBx, TBy = 17.5, 55.0, 17.5, 74.0
tmc("A", TAx, TAy, "GND")
tmc("B", TBx, TBy, "+3V3")
for ref, yy in (("C24", TAy - 7), ("C32", TBy - 7)):
    G("BULK" + ref)
    big("Capacitor_SMD", "CP_Elec_8x10", ref, "100uF 35V", 28.5, yy, 0, {"1": "+24V", "2": "GND"})
G("TMCIO")
R("1k", "TMC_TX", "PDN", 33, 64.5, 90)
R("0R", "TMC_RX", "PDN", 35, 64.5, 90)
G("MOTA")
MA = big("Connector_JST", "JST_XH_B4B-XH-A_1x04_P2.50mm_Vertical", "J10", "FEED MOTOR", 0.5, TAy - 7, 270, {"1": "A_OA1", "2": "A_OA2", "3": "A_OB1", "4": "A_OB2"})
G("MOTB")
MB = big("Connector_JST", "JST_XH_B4B-XH-A_1x04_P2.50mm_Vertical", "J11", "TRACK MOTOR", 0.5, TBy - 7, 270, {"1": "B_OA1", "2": "B_OA2", "3": "B_OB1", "4": "B_OB2"})

# ================================================================== bucks (right area, stacked) + 24 V parts
def buck(tag, x0, y0, out, adj, rtop=None):
    """LM22678 5A buck: U | L beside it | catch diode below U | output cap below L."""
    G("BUCK" + tag)
    sw, boot, fb = f"SW_{out}", f"BOOT_{out}", (f"FB_{out}" if adj else out)
    U = big("Package_TO_SOT_SMD", "TO-263-7_TabPin8", f"U{tag}", "LM22678TJ-ADJ" if adj else "LM22678TJ-5.0", x0, y0, 0,
            {"1": sw, "2": "+24V", "3": boot, "4": "GND", "5": "", "6": fb, "7": f"EN_{out}", "8": "GND"})
    x, y = center(U)
    C("10nF", boot, sw, x - 9, y - 8, 0)
    R("470k", "+24V", f"EN_{out}", x - 9, y - 11, 0)
    for k in (0, 1):
        C("10uF 50V", "+24V", "GND", x - 14 + 5.5 * k, y - 14, 0, "0805")
    G("IND" + tag)
    big("Inductor_SMD", "L_Bourns_SRP1245A", nextref("L"), "6.8uH Isat>=8A shielded", x0 + 17.5, y0, 0, {"1": sw, "2": out})
    G("DIO" + tag)
    big("Diode_SMD", "D_SMC", nextref("D"), "SK56 60V 5A Schottky", x0 + 3, y0 + 12.0, 0, {"1": "GND", "2": sw})
    G("COUT" + tag)
    big("Capacitor_SMD", "CP_Elec_8x10", nextref("C"), "220uF 16V low-ESR", x0 + 21, y0 + 13.3, 0, {"1": out, "2": "GND"})
    C("22uF 16V", out, "GND", x0 + 14, y0 + 14, 0, "0805")
    G("BUCK" + tag)
    if adj:
        R(rtop, out, fb, x + 8, y - 12, 0)
        R("1k 1%", fb, "GND", x + 12, y - 12, 0)
    return U
BX = 39.0
buck("10", BX, 23.0, "+6V", True, "3.65k 1%")
buck("11", BX, 46.0, "+5V", False)

# 24 V in (right column)
G("J1")
T24 = big("TerminalBlock", "TerminalBlock_bornier-2_P5.08mm", "J1", "24V IN", 75.4, 23.0, 90, {"1": "+24V", "2": "GND"})
G("C1")
big("Capacitor_SMD", "CP_Elec_8x10", "C1", "220uF 35V", 73.0, 35.0, 0, {"1": "+24V", "2": "GND"})
G("D33")
big("Diode_SMD", "D_SMB", "D33", "SMBJ26A TVS", 75.5, 46.0, 90, {"1": "+24V", "2": "GND"})
G("C30")
big("Capacitor_SMD", "CP_Elec_8x10", "C30", "100uF 16V (chain 6V)", 64.0, 9.5, 0, {"1": "+6V", "2": "GND"})

# ================================================================== output MOSFETs + terminals
loads = [("LIGHTS", "LOAD_LIGHTS", "G_LIGHTS"), ("SHEEN", "LOAD_SHEEN", "G_SHEEN"), ("FAN", "LOAD_FAN", "G_FAN")]
for i, (nm, lnet, gnet) in enumerate(loads, 1):
    x0 = 39.0 + 11.2 * (i - 1)
    G(f"TERM{i}")
    T = big("TerminalBlock", "TerminalBlock_bornier-2_P5.08mm", f"J{1 + i}", nm, x0, 77.5, 0, {"1": "+24V", "2": lnet})
    G(f"MOS{i}")
    Df = big("Diode_SMD", "D_SMA", f"D{1 + i}", "SS34 flyback", x0, 69.0, 0, {"1": "+24V", "2": lnet})
    Q = fp("Package_TO_SOT_SMD", "SOT-23", f"Q{i}", "AO3400A", x0 + 9.3, 72.2, 0)
    conn(Q, {"1": f"GATE{i}", "2": "GND", "3": lnet})
    R("100R", gnet, f"GATE{i}", x0 + 1.0, 74.0, 0)
    R("100k", f"GATE{i}", "GND", x0 + 4.2, 74.0, 0)

# ================================================================== sensor inputs, fan header, chain (top row)
sx = [0.3, 11.5, 22.7, 33.9]
for i, (nm, gp, vcc) in enumerate([("BELT HOME", "IN_BELT", "+3V3"), ("CARD CLEAR", "IN_CARD", "+3V3"),
                                   ("HALL 1", "IN_HALL1", "+5V"), ("HALL 2", "IN_HALL2", "+5V")], 1):
    G(f"SENS{i}")
    J = big("Connector_JST", "JST_XH_B3B-XH-A_1x03_P2.50mm_Vertical", f"J{20 + i}", nm, sx[i - 1], 0.6, 0, {"1": vcc, "2": "GND", "3": f"SIG{i}"})
    px, py = padxy(J, 1)
    R("10k", "+3V3", f"SIG{i}", px + 1, py + 8, 0)
    R("4.7k", f"SIG{i}", gp, px + 4, py + 8, 0)
G("CHAIN")
CH = big("Connector_JST", "JST_XH_B8B-XH-A_1x08_P2.50mm_Vertical", "J7", "CHAIN OUT", BW0 - 7.4, 1.0, 270, {"1": "+6V", "2": "+6V", "3": "GND", "4": "GND", "5": "SDA", "6": "SCL", "7": "ENUM", "8": ""})
# spare Pi-5-style fan header (JST-SH 1.0 mm): 1 +5V, 2 PWM, 3 GND, 4 TACH. The official Active Cooler can plug in here or into the Pi's own FAN header.
G("FANH")
FH = big("Connector_JST", "JST_SH_SM04B-SRSS-TB_1x04-1MP_P1.00mm_Horizontal", "J5", "FAN (Pi5 cooler pinout)", 46.2, 0.7, 0,
         {"1": "+5V", "2": "FAN_PWM", "3": "GND", "4": "FAN_TACH", "MP": "GND"})
# 5 V power out for the Touch Display 2 (it used to take 5 V / GND from Pi pins 2 and 6, which the HAT now occupies): 1 = +5V, 2 = GND
G("J6")
J6 = big("Connector_PinHeader_2.54mm", "PinHeader_1x02_P2.54mm_Vertical", "J6", "5V OUT (display)", 60.0, 9.0, 0, {"1": "+5V", "2": "GND"})
C("100nF", "+5V", "GND", 56.5, 11, 0)
R("100R", "FAN_PWM_G", "FAN_PWM", 47.5, 11, 0)
R("10k", "+3V3", "FAN_TACH", 50.5, 11, 0)
R("4.7k", "FAN_TACH", "FAN_TACH_G", 50.5, 12.8, 0)

# ================================================================== Raspberry Pi 40-pin socket (underside) + mounting
G("HDR")
HX, HY = PX + 32.5, PY + 3.5
HDR = fp("Connector_PinSocket_2.54mm", "PinSocket_2x20_P2.54mm_Vertical", "J40", "Pi GPIO 2x20 socket (bottom side)", HX, HY, 90)
_xs = [pcbnew.ToMM(p.GetPosition().x) for p in HDR.Pads()]; _ys = [pcbnew.ToMM(p.GetPosition().y) for p in HDR.Pads()]
HDR.SetPosition(VECTOR2I(mm(HX + (HX - (min(_xs) + max(_xs)) / 2)), mm(HY + (HY - (min(_ys) + max(_ys)) / 2))))
pi_nets = {2: "+5V", 4: "+5V", 3: "SDA", 5: "SCL", 7: "ENUM", 8: "RP_RX", 10: "RP_TX"}
for g in (6, 9, 14, 20, 25, 30, 34, 39):
    pi_nets[g] = "GND"
for p in HDR.Pads():
    px, py = pcbnew.ToMM(p.GetPosition().x), pcbnew.ToMM(p.GetPosition().y)
    col = round((px - HX) / 2.54 + 9.5)
    row_inner = py > HY
    pin = col * 2 + (1 if row_inner else 2)
    p.SetNumber(str(pin))
    if pin in pi_nets:
        p.SetNet(net(pi_nets[pin]))
for i, (x, y) in enumerate([(PX + 3.5, PY + 3.5), (PX + 61.5, PY + 3.5), (PX + 3.5, PY + 3.5 + 49), (PX + 61.5, PY + 3.5 + 49)], 1):
    fp("MountingHole", "MountingHole_2.7mm_M2.5_Pad", f"H{i}", "Pi M2.5 standoff", x, y, 0)
# (no separate M3 holes: the board is carried by the 4 Pi standoffs)

# ---- flip the baseline vertically so the parts sit BELOW the header (i.e. over the Pi) instead of above it
for f in board.GetFootprints():
    if GRP.get(f.m_Uuid.AsString(), "misc") == "HDR" or f.GetReference() in ("H5", "H6"): continue
    p = f.GetPosition(); f.SetPosition(VECTOR2I(mm(BW0) - p.x, mm(BH0) - p.y)); f.SetOrientationDegrees(f.GetOrientationDegrees() + 180)
for v in board.GetTracks():
    p = v.GetPosition(); v.SetPosition(VECTOR2I(mm(BW0) - p.x, mm(BH0) - p.y))

def legalize(Wb, Hb):
    def bbox(f):
        cy = f.GetCourtyard(pcbnew.F_Cu if f.GetLayer() == pcbnew.F_Cu else pcbnew.B_Cu)
        b = cy.BBox() if cy.OutlineCount() else f.GetBoundingBox(False, False)
        return pcbnew.ToMM(b.GetLeft()), pcbnew.ToMM(b.GetTop()), pcbnew.ToMM(b.GetRight()), pcbnew.ToMM(b.GetBottom())
    def is_small(f):
        if f.GetReference() in os.environ.get("EXTRA", "").split(","): return True
        return re.match(r"[CR]\d+$", f.GetReference()) and "Elec" not in str(f.GetFPID().GetLibItemName()) and "CP_" not in str(f.GetFPID().GetLibItemName())
    fps = list(board.GetFootprints())
    fixed = [(f, bbox(f)) for f in fps if not is_small(f)]
    placed = []          # bboxes of small parts already settled
    cands = sorted(((dx * 0.4, dy * 0.4) for dx in range(-35, 36) for dy in range(-35, 36)), key=lambda d: d[0] ** 2 + d[1] ** 2)
    G = 0.2
    def free(bb):
        if bb[0] < 1 or bb[1] < 1 or bb[2] > Wb - 1 or bb[3] > Hb - 1: return False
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



legalize(BW0, BH0)

# ================================================================== compaction: squeeze the baseline layout into W x H (gradual, blocks settle at every step)
import collections
def compact():
    info = {}                                   # uuid -> [footprint, group, rel-rect, x, y]
    groups = collections.defaultdict(list)
    for f in board.GetFootprints():
        u = f.m_Uuid.AsString(); g = GRP.get(u, "misc")
        if f.GetReference() in ("H5", "H6"): g = "M3" + f.GetReference()
        l, t, r, b = cbox(f)
        p = f.GetPosition(); x, y = pcbnew.ToMM(p.x), pcbnew.ToMM(p.y)
        h = float(os.environ.get('HALO', 0)) if f.GetReference() in ('U20', 'U21') else 0.0
        info[u] = [f, g, (l - x - h, t - y - h, r - x + h, b - y + h), x, y]
        groups[g].append(u)
    vias = [v for v in board.GetTracks() if v.Type() == pcbnew.PCB_VIA_T]     # only the RP2040 EP vias exist so far
    T = {g: [0.0, 0.0] for g in groups}
    fixed_groups = {"HDR", "M3H5", "M3H6"}
    ROW1 = {"SENS1", "SENS2", "SENS3", "SENS4", "FANH"}
    ids = list(info)
    gl = {g: [info[u] for u in groups[g]] for g in groups}
    def grect(g):
        l = t = 1e9; r = b = -1e9
        for f, _, rr, x, y in gl[g]:
            l = min(l, x + T[g][0] + rr[0]); t = min(t, y + T[g][1] + rr[1]); r = max(r, x + T[g][0] + rr[2]); b = max(b, y + T[g][1] + rr[3])
        return l, t, r, b
    def place_fixed(Wt, Ht):
        T["HDR"] = [(Wt - 65) - PX, 3.5 - PY]
        T["M3H5"] = [0.0, 0.0]
        T["M3H6"] = [(Wt - 4.0) - (BW0 - 4.0), 0.0]
    def clampg(g, Wt, Ht):
        l, t, r, b = grect(g)
        if g in ROW1:
            T[g][1] += (Ht - 0.6) - b
        else:
            if t < 0.6: T[g][1] += 0.6 - t
            if b > Ht - 0.6: T[g][1] -= b - (Ht - 0.6)
        l, t, r, b = grect(g)
        if g == "CHAIN": T[g][0] += 0.6 - l
        else:
            if l < 0.6: T[g][0] += 0.6 - l
            if r > Wt - 0.6: T[g][0] -= r - (Wt - 0.6)
    MARGIN = 0.15
    # net attraction between blocks (GND ignored; short critical nets weigh more)
    netg = collections.defaultdict(set)
    for u in ids:
        f, g = info[u][0], info[u][1]
        for p in f.Pads():
            n = p.GetNetname()
            if n and n != "GND": netg[n].add(g)
    pull = collections.defaultdict(float)
    for n, gs in netg.items():
        gs = sorted(gs)
        if len(gs) < 2 or len(gs) > 6: continue
        wgt = 1.0 / (len(gs) - 1)
        if re.match(r"(SW_|BOOT_|FB_|XIN|XOUT|QSPI_|CPI_|CPO_|VCP_|BRA_|BRB_|V5_|VREF_)", n): wgt *= 4
        elif re.match(r"(RP_D|CC|SIG|STEP|DIR|EN_|G_|GATE|LOAD)", n): wgt *= 1.5
        for i in range(len(gs)):
            for j in range(i + 1, len(gs)):
                pull[(gs[i], gs[j])] += wgt
    def relax(Wt, Ht, iters, attract=False):
        place_fixed(Wt, Ht)
        n_over, worst = 0, 0.0
        for it in range(iters):
            rect = {}
            for u in ids:
                f, g, rr, x, y = info[u]
                rect[u] = (x + T[g][0] + rr[0] - MARGIN / 2, y + T[g][1] + rr[1] - MARGIN / 2, x + T[g][0] + rr[2] + MARGIN / 2, y + T[g][1] + rr[3] + MARGIN / 2)
            disp = collections.defaultdict(lambda: [0.0, 0.0, 0])
            worst = 0.0; n_over = 0
            for i in range(len(ids)):
                a = ids[i]; ga = info[a][1]; ra = rect[a]
                for j in range(i + 1, len(ids)):
                    bb = ids[j]; gb = info[bb][1]
                    if ga == gb: continue
                    rb = rect[bb]
                    ox = min(ra[2], rb[2]) - max(ra[0], rb[0])
                    if ox <= 0: continue
                    oy = min(ra[3], rb[3]) - max(ra[1], rb[1])
                    if oy <= 0: continue
                    n_over += 1
                    fa, fb = ga in fixed_groups, gb in fixed_groups
                    if fa and fb: continue
                    if ox < oy:
                        amt = ox + 0.01; d = (1, 0) if (ra[0] + ra[2]) < (rb[0] + rb[2]) else (-1, 0)
                    else:
                        amt = oy + 0.01; d = (0, 1) if (ra[1] + ra[3]) < (rb[1] + rb[3]) else (0, -1)
                    wa = 0.0 if fa else (1.0 if fb else 0.5); wb = 0.0 if fb else (1.0 if fa else 0.5)
                    if ga in ROW1 and d[1]: wa, wb = 0.0, (1.0 if not fb else 0.0)
                    if gb in ROW1 and d[1]: wb, wa = 0.0, (1.0 if not fa else 0.0)
                    disp[ga][0] -= d[0] * amt * wa; disp[ga][1] -= d[1] * amt * wa; disp[ga][2] += 1
                    disp[gb][0] += d[0] * amt * wb; disp[gb][1] += d[1] * amt * wb; disp[gb][2] += 1
                    worst = max(worst, min(ox, oy))
            if n_over == 0 and it > 4 and not attract: break
            if attract:
                cen = {g: ((grect(g)[0] + grect(g)[2]) / 2, (grect(g)[1] + grect(g)[3]) / 2) for g in groups}
                for (ga, gb), wgt in pull.items():
                    dx, dy = cen[gb][0] - cen[ga][0], cen[gb][1] - cen[ga][1]
                    k = min(float(os.environ.get("ATT", "0.01")) * wgt, 0.05)
                    if ga not in fixed_groups: T[ga][0] += dx * k * 0.5; T[ga][1] += dy * k * 0.5
                    if gb not in fixed_groups: T[gb][0] -= dx * k * 0.5; T[gb][1] -= dy * k * 0.5
            for g, (dx, dy, n) in disp.items():
                if g in fixed_groups or n == 0: continue
                T[g][0] += dx / n; T[g][1] += dy / n
            for g in groups:
                if g not in fixed_groups: clampg(g, Wt, Ht)
        return n_over, worst
    N = 40
    for k in range(1, N + 1):
        t = k / N
        n_over, worst = relax(BW0 + (W - BW0) * t, BH0 + (H - BH0) * t, 25, True)
    n_over, worst = relax(W, H, 80, True)
    n_over, worst = relax(W, H, 500)
    print(f"compact -> {W} x {H}: overlapping pairs {n_over}, worst {worst:.2f} mm")
    if os.environ.get("DBG"):
        for i in range(len(ids)):
            for j in range(i + 1, len(ids)):
                a, bb = info[ids[i]], info[ids[j]]
                if a[1] == bb[1]: continue
                ra = (a[3] + T[a[1]][0] + a[2][0], a[4] + T[a[1]][1] + a[2][1], a[3] + T[a[1]][0] + a[2][2], a[4] + T[a[1]][1] + a[2][3])
                rb = (bb[3] + T[bb[1]][0] + bb[2][0], bb[4] + T[bb[1]][1] + bb[2][1], bb[3] + T[bb[1]][0] + bb[2][2], bb[4] + T[bb[1]][1] + bb[2][3])
                ox = min(ra[2], rb[2]) - max(ra[0], rb[0]); oy = min(ra[3], rb[3]) - max(ra[1], rb[1])
                if ox > -0.15 and oy > -0.15: print("  overlap", a[0].GetReference(), a[1], "|", bb[0].GetReference(), bb[1], round(ox, 2), round(oy, 2))
    for u in ids:
        f, g, rr, x, y = info[u]
        f.SetPosition(VECTOR2I(mm(x + T[g][0]), mm(y + T[g][1])))
    for v in vias:
        p = v.GetPosition(); v.SetPosition(VECTOR2I(p.x + mm(T["RP"][0]), p.y + mm(T["RP"][1])))
    return n_over
if True:
    left = compact()
    if left and not os.environ.get("FORCE"):
        print("COMPACT FAILED: overlaps remain"); sys.exit(2)

def fpos(ref):
    for f in board.GetFootprints():
        if f.GetReference() == ref:
            return pcbnew.ToMM(f.GetPosition().x), pcbnew.ToMM(f.GetPosition().y)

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
label("MTG MAIN v3 (Pi HAT)", W / 2 - 9, H - 1.7, 0.9)
for _r, _t, _dx, _dy in (("J1", "24V IN", -5.5, 0), ("J2", "LIGHTS", 3.0, -5.2), ("J3", "SHEEN", 3.0, -5.2), ("J4", "FAN", 3.0, -5.2),
                         ("J7", "CHAIN OUT", 10, 5.2), ("J5", "PI5 FAN", 0, 5.0), ("J10", "FEED", 2.5, -8.0), ("J11", "TRACK", 2.5, -8.0),
                         ("J6", "5V OUT", 0, -2.5)):
    _p = fpos(_r)
    if _p: label(_t, _p[0] + _dx, _p[1] + _dy, 0.7)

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

legalize(W, H)

# pre-routed GND stubs for QFN pins that the autorouter can't reach (TESTEN on the RP2040, unused pin 25 on the TMC2209s)
def gnd_stub(f, pad, dx, dy):
    px, py = padxy(f, pad)
    v = pcbnew.PCB_VIA(board); v.SetPosition(VECTOR2I(mm(px + dx), mm(py + dy))); v.SetDrill(mm(0.3)); v.SetWidth(mm(0.6)); v.SetNet(net("GND")); board.Add(v)
    t = pcbnew.PCB_TRACK(board); t.SetStart(VECTOR2I(mm(px), mm(py))); t.SetEnd(VECTOR2I(mm(px + dx), mm(py + dy))); t.SetWidth(mm(0.2)); t.SetLayer(pcbnew.F_Cu); t.SetNet(net("GND")); board.Add(t)
for f in board.GetFootprints():
    if f.GetReference() == "U1":
        px, py = padxy(f, 19)     # TESTEN -> straight into the exposed ground pad
        t = pcbnew.PCB_TRACK(board); t.SetStart(VECTOR2I(mm(px), mm(py))); t.SetEnd(VECTOR2I(mm(px), mm(py - 2.0))); t.SetWidth(mm(0.2)); t.SetLayer(pcbnew.F_Cu); t.SetNet(net("GND")); board.Add(t)
    if f.GetReference() in ("U20", "U21"):      # pin 25 (GND): short track straight inward onto the exposed pad (keeps the outside free for pins 24/26)
        px, py = padxy(f, 25); _cx, _cy = center(f); _d = math.hypot(_cx - px, _cy - py)
        t = pcbnew.PCB_TRACK(board); t.SetStart(VECTOR2I(mm(px), mm(py))); t.SetEnd(VECTOR2I(mm(px + (_cx - px) / _d * 1.6), mm(py + (_cy - py) / _d * 1.6))); t.SetWidth(mm(0.2)); t.SetLayer(pcbnew.F_Cu); t.SetNet(net("GND")); board.Add(t)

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
