#!/usr/bin/env python3
"""Main board generator (KiCad 7 pcbnew API). The NETS/pin tables below ARE the schematic.

Plug-in modules (nothing fine-pitch is soldered by us):
  * Raspberry Pi Pico (2 x 1x20 sockets)  - runs Klipper, USB to the Pi
  * 2 x BIGTREETECH TMC2209 V1.2 StepStick-format drivers (4 x 1x08 sockets)
    J1 row pin 1..8 = EN, MS1, MS2, PDN, PDN, CLK, STEP, DIR
    J2 row pin 1..8 = VM, GND, A2, A1, B1, B2, VCC_IO, GND   (BTT V1.2 manual / bttwiki)
Power comes in on screw terminals from the existing converters (24 V PSU, 6 V module, 5 V converter).
"""
import os, sys
import pcbnew
from pcbnew import FromMM as mm, VECTOR2I

FP = "/usr/share/kicad/footprints"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "main_board.kicad_pcb")
W, H = 120.0, 64.0
board = pcbnew.BOARD()

# ---------------- rules ----------------
ds = board.GetDesignSettings()
ds.SetCopperLayerCount(2)
ds.m_TrackMinWidth = mm(0.2)
ds.m_MinClearance = mm(0.2)
ds.m_ViasMinSize = mm(0.6)
ds.m_ViasMinAnnulus = mm(0.15)
ds.m_MinThroughDrill = mm(0.3)
ns = ds.m_NetSettings
d = ns.m_DefaultNetClass
d.SetClearance(mm(0.2)); d.SetTrackWidth(mm(0.3)); d.SetViaDiameter(mm(0.8)); d.SetViaDrill(mm(0.4))

def netclass(name, width, clr, via, drill):
    nc = pcbnew.NETCLASS(name)
    nc.SetTrackWidth(mm(width)); nc.SetClearance(mm(clr))
    nc.SetViaDiameter(mm(via)); nc.SetViaDrill(mm(drill))
    ns.m_NetClasses[name] = nc
    return name
netclass("P24", 1.5, 0.3, 1.0, 0.5)     # 24 V rail: motors, lights, fan
netclass("P6", 1.5, 0.3, 1.0, 0.5)      # 6 V rail (the chain trunk itself is a wide manual track)
netclass("P5", 0.8, 0.25, 0.8, 0.4)
netclass("LOAD", 1.5, 0.3, 1.0, 0.5)    # MOSFET switched-negative nets
netclass("MOT", 1.0, 0.25, 0.8, 0.4)    # motor coil nets

nets = {}
def net(name):
    if name not in nets:
        n = pcbnew.NETINFO_ITEM(board, name)
        board.Add(n)
        nets[name] = n
    return nets[name]

CLASS = {"+24V": "P24", "+6V": "P6", "+5V": "P5",
         "LOAD_LIGHTS": "LOAD", "LOAD_SHEEN": "LOAD", "LOAD_FAN": "LOAD",
         "A_A1": "MOT", "A_A2": "MOT", "A_B1": "MOT", "A_B2": "MOT",
         "B_A1": "MOT", "B_A2": "MOT", "B_B1": "MOT", "B_B2": "MOT"}

# ---------------- helpers ----------------
def fp(lib, name, ref, value, x, y, rot=0):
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

def pads_of(f):
    return {p.GetNumber(): p.GetPosition() for p in f.Pads()}

def along_x(f):
    """True when pad 1 is left of the last pad (row runs left->right)."""
    ps = [(int(k), v.x) for k, v in pads_of(f).items() if k.isdigit()]
    ps.sort()
    return ps[0][1] < ps[-1][1]

def place_row(lib, name, ref, value, x, y, left_to_right=True):
    """Place a vertical 1xN socket so its pads run along +x; pad 1 at the left (or right)."""
    for rot in (90, 270):
        f = fp(lib, name, ref, value, x, y, rot)
        if along_x(f) == left_to_right:
            return f
        board.Remove(f)
    sys.exit("could not orient " + ref)

# ---------------- Raspberry Pi Pico (USB end toward the left edge) ----------------
PX0, PY_TOP, PY_BOT = 10.0, 7.0, 7.0 + 17.78
PICO_L = place_row("Connector_PinSocket_2.54mm", "PinSocket_1x20_P2.54mm_Vertical", "XP1", "Pico left (pins 1-20)", PX0, PY_BOT, True)
PICO_R = place_row("Connector_PinSocket_2.54mm", "PinSocket_1x20_P2.54mm_Vertical", "XP2", "Pico right (pins 21-40)", PX0 + 19 * 2.54, PY_TOP, False)

pico_left = {   # Pico pin number (1..20) -> net
    "1": "TMC_TX", "2": "TMC_RX", "3": "GND",
    "4": "STEP_A", "5": "DIR_A", "6": "EN_A", "7": "STEP_B", "8": "GND",
    "9": "DIR_B", "10": "EN_B", "11": "IN_BELT", "12": "IN_CARD", "13": "GND",
    "14": "IN_HALL1", "15": "IN_HALL2", "16": "G_LIGHTS", "17": "G_SHEEN", "18": "GND",
    "19": "G_FAN", "20": "",
}
conn(PICO_L, pico_left)
pico_right = {  # Pico pin 21..40 -> pad 1..20 of the right socket
    23: "GND", 28: "GND", 33: "GND", 36: "+3V3", 38: "GND",
}
conn(PICO_R, {str(k - 20): v for k, v in pico_right.items()})

# ---------------- TMC2209 driver sockets ----------------
def driver(tag, x, j1net, j2net):
    J1 = place_row("Connector_PinSocket_2.54mm", "PinSocket_1x08_P2.54mm_Vertical", f"X{tag}1", f"TMC2209 {tag} J1", x, 34.0, True)
    J2 = place_row("Connector_PinSocket_2.54mm", "PinSocket_1x08_P2.54mm_Vertical", f"X{tag}2", f"TMC2209 {tag} J2", x, 34.0 + 15.24, True)
    conn(J1, j1net); conn(J2, j2net)
    return J1, J2

driver("A", 10.0,
       {"1": "EN_A", "2": "GND", "3": "GND", "4": "PDN", "5": "PDN", "6": "GND", "7": "STEP_A", "8": "DIR_A"},   # address 0: MS1,MS2 low
       {"1": "+24V", "2": "GND", "3": "A_A2", "4": "A_A1", "5": "A_B1", "6": "A_B2", "7": "+3V3", "8": "GND"})
driver("B", 38.0,
       {"1": "EN_B", "2": "+3V3", "3": "GND", "4": "PDN", "5": "PDN", "6": "GND", "7": "STEP_B", "8": "DIR_B"},  # address 1: MS1 high
       {"1": "+24V", "2": "GND", "3": "B_A2", "4": "B_A1", "5": "B_B1", "6": "B_B2", "7": "+3V3", "8": "GND"})

# motor connectors: coil A on pins 1-2, coil B on pins 3-4
MA = fp("Connector_JST", "JST_XH_B4B-XH-A_1x04_P2.50mm_Vertical", "J10", "FEED MOTOR", 12.0, 58.0, 0)
conn(MA, {"1": "A_A1", "2": "A_A2", "3": "A_B1", "4": "A_B2"})
MB = fp("Connector_JST", "JST_XH_B4B-XH-A_1x04_P2.50mm_Vertical", "J11", "TRACK MOTOR", 40.0, 58.0, 0)
conn(MB, {"1": "B_A1", "2": "B_A2", "3": "B_B1", "4": "B_B2"})

CVA = fp("Capacitor_THT", "CP_Radial_D6.3mm_P2.50mm", "C10", "100uF 35V", 30.0, 56.5, 0)
conn(CVA, {"1": "+24V", "2": "GND"})
CVB = fp("Capacitor_THT", "CP_Radial_D6.3mm_P2.50mm", "C11", "100uF 35V", 54.0, 57.0, 0)
conn(CVB, {"1": "+24V", "2": "GND"})

R_TX = fp("Resistor_SMD", "R_0603_1608Metric", "R10", "1k", 32.0, 30.0, 0)       # Pico TX -> PDN (single-wire UART)
conn(R_TX, {"1": "TMC_TX", "2": "PDN"})
# TMC_RX is wired straight to PDN: tie them with a 0 ohm link so the schematic shows it
R_RX = fp("Resistor_SMD", "R_0603_1608Metric", "R11", "0R", 35.0, 30.0, 0)
conn(R_RX, {"1": "TMC_RX", "2": "PDN"})
R_ENA = fp("Resistor_SMD", "R_0603_1608Metric", "R12", "10k", 22.0, 30.0, 0)
conn(R_ENA, {"1": "+3V3", "2": "EN_A"})
R_ENB = fp("Resistor_SMD", "R_0603_1608Metric", "R13", "10k", 50.0, 30.0, 0)
conn(R_ENB, {"1": "+3V3", "2": "EN_B"})

# ---------------- 24 V input + switched 24 V outputs ----------------
T24 = fp("TerminalBlock", "TerminalBlock_bornier-2_P5.08mm", "J1", "24V IN", 100.0, 8.0, 0)
conn(T24, {"1": "+24V", "2": "GND"})
DTVS = fp("Diode_SMD", "D_SMB", "D1", "SMBJ26A TVS", 104.0, 15.5, 0)
conn(DTVS, {"1": "+24V", "2": "GND"})       # KiCad D_SMB: pad 1 = cathode on +24V, anode on GND
CIN = fp("Capacitor_THT", "CP_Radial_D8.0mm_P3.50mm", "C1", "220uF 35V", 113.0, 17.0, 0)
conn(CIN, {"1": "+24V", "2": "GND"})

loads = [("LIGHTS", "LOAD_LIGHTS", "G_LIGHTS", 64.0), ("SHEEN", "LOAD_SHEEN", "G_SHEEN", 75.0), ("FAN", "LOAD_FAN", "G_FAN", 86.0)]
for i, (nm, lnet, gnet, x) in enumerate(loads, 1):
    T = fp("TerminalBlock", "TerminalBlock_bornier-2_P5.08mm", f"J{1+i}", nm, x, 8.0, 0)
    conn(T, {"1": "+24V", "2": lnet})
    Q = fp("Package_TO_SOT_SMD", "SOT-23", f"Q{i}", "AO3400A", x + 2.0, 17.0, 0)
    conn(Q, {"1": f"GATE{i}", "2": "GND", "3": lnet})          # SOT-23: 1 gate, 2 source, 3 drain
    Rg = fp("Resistor_SMD", "R_0603_1608Metric", f"R{20+i}", "100R", x - 1.0, 21.0, 0)
    conn(Rg, {"1": gnet, "2": f"GATE{i}"})
    Rp = fp("Resistor_SMD", "R_0603_1608Metric", f"R{25+i}", "100k", x + 2.5, 21.0, 0)
    conn(Rp, {"1": f"GATE{i}", "2": "GND"})
    Df = fp("Diode_SMD", "D_SMA", f"D{1+i}", "SS34 flyback", x + 4.0, 26.0, 0)
    conn(Df, {"1": "+24V", "2": lnet})                          # KiCad D_SMA: pad 1 = cathode

# ---------------- 6 V in (to the chain), 5 V in ----------------
T5 = fp("TerminalBlock", "TerminalBlock_bornier-2_P5.08mm", "J5", "5V IN", 100.0, 27.0, 0)
conn(T5, {"1": "+5V", "2": "GND"})
T6 = fp("TerminalBlock", "TerminalBlock_bornier-2_P5.08mm", "J6", "6V IN", 64.0, 46.0, 0)
conn(T6, {"1": "+6V", "2": "GND"})
C6 = fp("Capacitor_THT", "CP_Radial_D8.0mm_P3.50mm", "C2", "470uF 16V", 80.0, 46.0, 0)
conn(C6, {"1": "+6V", "2": "GND"})

# chain connector: matches the bin boards' J1/J2 (pins 1,2 = 6 V, 3,4 = GND, 5 SDA, 6 SCL, 7 ENUM, 8 spare)
CH = fp("Connector_JST", "JST_XH_B8B-XH-A_1x08_P2.50mm_Vertical", "J7", "CHAIN OUT", 64.0, 36.0, 0)
conn(CH, {"1": "+6V", "2": "+6V", "3": "GND", "4": "GND", "5": "SDA", "6": "SCL", "7": "ENUM", "8": ""})
# Pi link (short cable to the Pi header): GND, SDA(pin 3), SCL(pin 5), ENUM(GPIO17, pin 11)
PL = fp("Connector_JST", "JST_XH_B4B-XH-A_1x04_P2.50mm_Vertical", "J8", "PI LINK", 96.0, 38.0, 0)
conn(PL, {"1": "GND", "2": "SDA", "3": "SCL", "4": "ENUM"})

# ---------------- sensor inputs ----------------
inputs = [("BELT HOME", "IN_BELT", "+3V3", 66.0), ("CARD CLEAR", "IN_CARD", "+3V3", 77.0),
          ("HALL 1", "IN_HALL1", "+5V", 88.0), ("HALL 2", "IN_HALL2", "+5V", 99.0)]
for i, (nm, gp, vcc, x) in enumerate(inputs, 1):
    J = fp("Connector_JST", "JST_XH_B3B-XH-A_1x03_P2.50mm_Vertical", f"J{20+i}", nm, x, 58.0, 0)
    conn(J, {"1": vcc, "2": "GND", "3": f"SIG{i}"})
    Rpu = fp("Resistor_SMD", "R_0603_1608Metric", f"R{30+i}", "10k", x + 1.0, 52.5, 0)
    conn(Rpu, {"1": "+3V3", "2": f"SIG{i}"})
    Rs = fp("Resistor_SMD", "R_0603_1608Metric", f"R{40+i}", "4.7k", x + 4.0, 52.5, 0)
    conn(Rs, {"1": f"SIG{i}", "2": gp})

for i, (x, y) in enumerate([(4, 4), (116, 4), (4, 60), (116, 60)], 1):
    fp("MountingHole", "MountingHole_3.2mm_M3", f"H{i}", "M3", x, y, 0)

# ---------------- outline ----------------
def edge(x1, y1, x2, y2):
    s = pcbnew.PCB_SHAPE(board)
    s.SetShape(pcbnew.SHAPE_T_SEGMENT); s.SetLayer(pcbnew.Edge_Cuts)
    s.SetStart(VECTOR2I(mm(x1), mm(y1))); s.SetEnd(VECTOR2I(mm(x2), mm(y2))); s.SetWidth(mm(0.1))
    board.Add(s)
for a, b in [((0, 0), (W, 0)), ((W, 0), (W, H)), ((W, H), (0, H)), ((0, H), (0, 0))]:
    edge(*a, *b)

# ---------------- silkscreen ----------------
def label(text, x, y, size=1.0):
    t = pcbnew.PCB_TEXT(board)
    t.SetText(text); t.SetPosition(VECTOR2I(mm(x), mm(y)))
    t.SetLayer(pcbnew.F_SilkS); t.SetTextSize(VECTOR2I(mm(size), mm(size))); t.SetTextThickness(mm(0.15))
    board.Add(t)
label("PICO (USB to the left)", 14, 3.2, 0.9)
label("DRV A FEED (addr 0)", 10, 30.5, 0.8)
label("DRV B TRACK (addr 1)", 38, 41.2, 0.8)
label("COIL A=1-2  COIL B=3-4", 10, 62.0, 0.8)
label("COIL A=1-2  COIL B=3-4", 38, 62.0, 0.8)
label("LIGHTS / SHEEN / FAN:  + and switched -", 64, 3.5, 0.8)
label("24V IN  + / -", 100, 3.5, 0.8)
label("5V IN  + / -", 100, 23.5, 0.8)
label("6V IN  + / -", 64, 42.0, 0.8)
label("CHAIN OUT (to bin 1)", 64, 32.0, 0.8)
label("PI LINK  GND SDA SCL ENUM", 94, 34.0, 0.8)
label("INPUTS: +V GND SIG", 66, 49.5, 0.8)
label("MTG MAIN BOARD v1", 88, 62.0, 1.0)

# ---------------- fixed wide 6 V trunk: 6V terminal pad 1 -> chain pins 1,2 (bottom layer) ----------------
def pad_pos(f, n):
    for p in f.Pads():
        if p.GetNumber() == n:
            return p.GetPosition()
def track(p1, p2, layer, width, netname):
    t = pcbnew.PCB_TRACK(board)
    t.SetStart(p1); t.SetEnd(p2); t.SetLayer(layer); t.SetWidth(mm(width)); t.SetNet(net(netname))
    board.Add(t)
c1, c2, t6 = pad_pos(CH, "1"), pad_pos(CH, "2"), pad_pos(T6, "1")
track(c1, c2, pcbnew.B_Cu, 2.0, "+6V")
track(c1, VECTOR2I(c1.x, t6.y), pcbnew.B_Cu, 2.5, "+6V")
track(VECTOR2I(c1.x, t6.y), t6, pcbnew.B_Cu, 2.5, "+6V")

# net classes onto the nets
for nm, cls in CLASS.items():
    n = net(nm)
    n.SetNetClass(ns.m_NetClasses[cls])
board.BuildListOfNets()

# ---------------- GND pours ----------------
def pour(layer):
    z = pcbnew.ZONE(board)
    z.SetLayer(layer); z.SetNet(net("GND")); z.SetMinThickness(mm(0.2)); z.SetLocalClearance(mm(0.3))
    z.SetPadConnection(pcbnew.ZONE_CONNECTION_FULL)
    z.SetIslandRemovalMode(pcbnew.ISLAND_REMOVAL_MODE_ALWAYS)
    ol = z.Outline(); ol.NewOutline()
    for (x, y) in [(0.3, 0.3), (W - 0.3, 0.3), (W - 0.3, H - 0.3), (0.3, H - 0.3)]:
        ol.Append(mm(x), mm(y))
    board.Add(z)
pour(pcbnew.F_Cu); pour(pcbnew.B_Cu)

pcbnew.SaveBoard(OUT, board)
print("wrote", OUT)
for r in ("XP1", "XP2", "XA1", "XA2"):
    f = board.FindFootprintByReference(r)
    ps = pads_of(f)
    print(r, "pad1", round(pcbnew.ToMM(ps["1"].x), 2), round(pcbnew.ToMM(ps["1"].y), 2), "last", round(pcbnew.ToMM(ps[str(len(ps))].x), 2))
