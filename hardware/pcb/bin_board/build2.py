#!/usr/bin/env python3
"""Bin board generator (KiCad 7 pcbnew API).

Run:  python3 build.py            -> bin_board.kicad_pcb (placed, unrouted)
Then: route.sh                    -> Freerouting + DRC + fab outputs

Pin numbers for U1 were read from KiCad's ATtiny406-S symbol (ATtiny1616-S extends it).
Electrical connections are the NETS table below; that table IS the schematic.
"""
import os, sys
import pcbnew
from pcbnew import FromMM as mm, VECTOR2I

FP = "/usr/share/kicad/footprints"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "bin_board.kicad_pcb")

W, H = float(os.environ.get("BW",58)), float(os.environ.get("BH",36))
OUT = os.environ.get("OUT", OUT)
L = eval(open(os.environ.get("LAYOUT","layout.py")).read())
board = pcbnew.BOARD()

# ---------- design rules (PCBWay standard 2-layer is well inside these) ----------
ds = board.GetDesignSettings()
ds.SetCopperLayerCount(2)
ds.m_TrackMinWidth = mm(0.2)
ds.m_MinClearance = mm(0.2)
ds.m_ViasMinSize = mm(0.6)
ds.m_ViasMinAnnulus = mm(0.15)
ds.m_MinThroughDrill = mm(0.3)
nc = ds.m_NetSettings.m_DefaultNetClass
nc.SetClearance(mm(0.2))
nc.SetTrackWidth(mm(0.4))
nc.SetViaDiameter(mm(0.8))
nc.SetViaDrill(mm(0.4))

# ---------- nets ----------
nets = {}
def net(name):
    if name not in nets:
        n = pcbnew.NETINFO_ITEM(board, name)
        board.Add(n)
        nets[name] = n
    return nets[name]

for n in ["+6V", "GND", "+3V3", "SDA", "SCL", "ENUM_IN", "ENUM_OUT", "SPARE",
          "SERVO_PWM", "SERVO_SIG", "BEAM_RX", "TOF_SDA", "TOF_SCL", "UPDI", "LED_A", "LED_K"]:
    net(n)

# ---------- footprint helper ----------
def fp(lib, name, ref, value, x, y, rot=0):
    f = pcbnew.FootprintLoad(f"{FP}/{lib}.pretty", name)
    if f is None:
        sys.exit(f"missing footprint {lib}:{name}")
    f.SetReference(ref)
    f.SetValue(value)
    f.SetPosition(VECTOR2I(mm(x), mm(y)))
    f.SetOrientationDegrees(rot)
    board.Add(f)
    return f

def conn(f, pinmap):
    """pinmap: {pad_number: net_name}"""
    for p in f.Pads():
        num = p.GetNumber()
        if num in pinmap:
            p.SetNet(net(pinmap[num]))

# ---------- components ----------
# U1 ATtiny1616 SOIC-20 (pin numbers per KiCad symbol)
U1 = fp("Package_SO", "SOIC-20W_7.5x12.8mm_P1.27mm", "U1", "ATtiny1616-SU", *L["U1"])
conn(U1, {
    "1": "+3V3",        # VCC
    "20": "GND",
    "10": "SDA",        # PB1  TWI0 SDA
    "11": "SCL",        # PB0  TWI0 SCL
    "9": "SERVO_PWM",   # PB2  servo pulse
    "5": "BEAM_RX",     # PA7  beam receiver
    "2": "TOF_SDA",     # PA4  soft-I2C to VL53L1X
    "3": "TOF_SCL",     # PA5
    "4": "ENUM_IN",     # PA6  enumeration in
    "12": "ENUM_OUT",   # PC0  enumeration out
    "13": "LED_A",      # PC1  status LED
    "16": "UPDI",       # PA0  UPDI programming
})

# U2 AMS1117-3.3: 1 GND, 2 VO, 3 VI, tab VO
U2 = fp("Package_TO_SOT_SMD", "SOT-223-3_TabPin2", "U2", "AMS1117-3.3", *L["U2"])
conn(U2, {"1": "GND", "2": "+3V3", "3": "+6V"})

C1 = fp("Capacitor_SMD", "C_0805_2012Metric", "C1", "10uF 25V", *L["C1"])
conn(C1, {"1": "+6V", "2": "GND"})
C2 = fp("Capacitor_Tantalum_SMD", "CP_EIA-3528-21_Kemet-B", "C2", "22uF 16V tantalum", *L["C2"])
conn(C2, {"1": "+3V3", "2": "GND"})
C3 = fp("Capacitor_SMD", "C_0603_1608Metric", "C3", "100nF", *L["C3"])
conn(C3, {"1": "+3V3", "2": "GND"})
C4 = fp("Capacitor_SMD", "C_0805_2012Metric", "C4", "1uF", *L["C4"])
conn(C4, {"1": "+3V3", "2": "GND"})
C5 = fp("Capacitor_SMD", "CP_Elec_6.3x5.4", "C5", "100uF 16V", *L["C5"])
conn(C5, {"1": "+6V", "2": "GND"})

R1 = fp("Resistor_SMD", "R_0603_1608Metric", "R1", "220R", *L["R1"])
conn(R1, {"1": "SERVO_PWM", "2": "SERVO_SIG"})
R2 = fp("Resistor_SMD", "R_0603_1608Metric", "R2", "10k", *L["R2"])
conn(R2, {"1": "+3V3", "2": "BEAM_RX"})
R3 = fp("Resistor_SMD", "R_0603_1608Metric", "R3", "1k", *L["R3"])
conn(R3, {"1": "LED_A", "2": "LED_K"})
D1 = fp("LED_SMD", "LED_0603_1608Metric", "D1", "green LED", *L["D1"])
conn(D1, {"1": "GND", "2": "LED_K"})   # pad1 = cathode in KiCad LED footprints
R4 = fp("Resistor_SMD", "R_0603_1608Metric", "R4", "4.7k", *L["R4"])
conn(R4, {"1": "+3V3", "2": "TOF_SDA"})
R5 = fp("Resistor_SMD", "R_0603_1608Metric", "R5", "4.7k", *L["R5"])
conn(R5, {"1": "+3V3", "2": "TOF_SCL"})

# Chain connectors, JST XH 8-pin (locking). Both identical, wired straight through.
# pin: 1,2 = +6V  3,4 = GND  5 SDA  6 SCL  7 ENUM  8 SPARE
J_IN = fp("Connector_JST", "JST_XH_B8B-XH-A_1x08_P2.50mm_Vertical", "J1", "CHAIN IN", *L["J1"])
J_OUT = fp("Connector_JST", "JST_XH_B8B-XH-A_1x08_P2.50mm_Vertical", "J2", "CHAIN OUT", *L["J2"])
conn(J_IN, {"1": "+6V", "2": "+6V", "3": "GND", "4": "GND", "5": "SDA", "6": "SCL", "7": "ENUM_IN", "8": "SPARE"})
conn(J_OUT, {"1": "+6V", "2": "+6V", "3": "GND", "4": "GND", "5": "SDA", "6": "SCL", "7": "ENUM_OUT", "8": "SPARE"})

# Field connectors, 2.54 mm headers (take ordinary Dupont sockets)
J3 = fp("Connector_PinHeader_2.54mm", "PinHeader_1x03_P2.54mm_Vertical", "J3", "SERVO", *L["J3"])
conn(J3, {"1": "GND", "2": "+6V", "3": "SERVO_SIG"})        # standard servo order GND / V+ / signal
J4 = fp("Connector_PinHeader_2.54mm", "PinHeader_1x02_P2.54mm_Vertical", "J4", "BEAM TX", *L["J4"])
conn(J4, {"1": "+3V3", "2": "GND"})
J5 = fp("Connector_PinHeader_2.54mm", "PinHeader_1x03_P2.54mm_Vertical", "J5", "BEAM RX", *L["J5"])
conn(J5, {"1": "+3V3", "2": "GND", "3": "BEAM_RX"})
J6 = fp("Connector_PinHeader_2.54mm", "PinHeader_1x04_P2.54mm_Vertical", "J6", "DIST SENSOR", *L["J6"])
conn(J6, {"1": "+3V3", "2": "GND", "3": "TOF_SDA", "4": "TOF_SCL"})
J7 = fp("Connector_PinHeader_2.54mm", "PinHeader_1x03_P2.54mm_Vertical", "J7", "UPDI PROG", *L["J7"])
conn(J7, {"1": "+3V3", "2": "UPDI", "3": "GND"})

for i, (x, y) in enumerate(L["H"], 1):
    h = fp("MountingHole", "MountingHole_3.2mm_M3", f"H{i}", "M3", x, y, 0)

# ---------- board outline ----------
def edge(x1, y1, x2, y2):
    s = pcbnew.PCB_SHAPE(board)
    s.SetShape(pcbnew.SHAPE_T_SEGMENT)
    s.SetLayer(pcbnew.Edge_Cuts)
    s.SetStart(VECTOR2I(mm(x1), mm(y1)))
    s.SetEnd(VECTOR2I(mm(x2), mm(y2)))
    s.SetWidth(mm(0.1))
    board.Add(s)
for a, b in [((0, 0), (W, 0)), ((W, 0), (W, H)), ((W, H), (0, H)), ((0, H), (0, 0))]:
    edge(*a, *b)

# ---------- silkscreen labels ----------
def label(text, x, y, size=1.0):
    t = pcbnew.PCB_TEXT(board)
    t.SetText(text)
    t.SetPosition(VECTOR2I(mm(x), mm(y)))
    t.SetLayer(pcbnew.F_SilkS)
    t.SetTextSize(pcbnew.VECTOR2I(mm(size), mm(size)))
    t.SetTextThickness(mm(0.15))
    board.Add(t)
label("MTG BIN BOARD v1", L["TXT"][0], L["TXT"][1], 1.0)

def pad_pos(f, num):
    for p in f.Pads():
        if p.GetNumber() == num:
            return p.GetPosition()

# ---------- GND pours both layers ----------
def pour(layer, netname):
    z = pcbnew.ZONE(board)
    z.SetLayer(layer)
    z.SetNet(net(netname))
    z.SetMinThickness(mm(0.2))
    z.SetLocalClearance(mm(0.3))
    z.SetPadConnection(pcbnew.ZONE_CONNECTION_FULL)
    z.SetIslandRemovalMode(pcbnew.ISLAND_REMOVAL_MODE_ALWAYS)
    ol = z.Outline()
    ol.NewOutline()
    for (x, y) in [(0.3, 0.3), (W - 0.3, 0.3), (W - 0.3, H - 0.3), (0.3, H - 0.3)]:
        ol.Append(mm(x), mm(y))
    board.Add(z)
    return z
pour(pcbnew.F_Cu, "GND")
pour(pcbnew.B_Cu, "GND")

pcbnew.SaveBoard(OUT, board)
print("wrote", OUT)
if False: print("J1 pad1", pcbnew.ToMM(a1.x), pcbnew.ToMM(a1.y), "pad8", [pcbnew.ToMM(v) for v in (pad_pos(J_IN, '8').x, pad_pos(J_IN, '8').y)])
if False: print("J2 pad1", pcbnew.ToMM(b1.x), pcbnew.ToMM(b1.y))
if False: print("J3 pads", [(p.GetNumber(), round(pcbnew.ToMM(p.GetPosition().x),2), round(pcbnew.ToMM(p.GetPosition().y),2)) for p in J3.Pads()])
