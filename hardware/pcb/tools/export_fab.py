#!/usr/bin/env python3
"""Export PCBWay fab + assembly files. usage: export_fab.py routed.kicad_pcb out_dir name"""
import sys, os, csv, shutil, zipfile, subprocess, collections, pcbnew
brd, out, name = sys.argv[1:4]
b = pcbnew.LoadBoard(brd)
gd = os.path.join(out, "gerbers"); shutil.rmtree(gd, ignore_errors=True); os.makedirs(gd)
pc = pcbnew.PLOT_CONTROLLER(b); po = pc.GetPlotOptions()
po.SetOutputDirectory(gd)
if b.GetCopperLayerCount() < 4: pass; po.SetPlotFrameRef(False); po.SetUseGerberProtelExtensions(True)
po.SetSubtractMaskFromSilk(True); po.SetUseAuxOrigin(False); po.SetCreateGerberJobFile(False)
for lid, nm in [(pcbnew.F_Cu, "F_Cu"), (pcbnew.In1_Cu, "In1_Cu"), (pcbnew.In2_Cu, "In2_Cu"), (pcbnew.B_Cu, "B_Cu"), (pcbnew.F_Mask, "F_Mask"), (pcbnew.B_Mask, "B_Mask"),
                (pcbnew.F_SilkS, "F_SilkS"), (pcbnew.B_SilkS, "B_SilkS"), (pcbnew.F_Paste, "F_Paste"), (pcbnew.Edge_Cuts, "Edge_Cuts")]:
    pc.SetLayer(lid); pc.OpenPlotfile(nm, pcbnew.PLOT_FORMAT_GERBER, nm); pc.PlotLayer()
pc.ClosePlot()
ew = pcbnew.EXCELLON_WRITER(b); ew.SetOptions(False, False, b.GetDesignSettings().GetAuxOrigin(), False)
ew.SetFormat(True); ew.CreateDrillandMapFilesSet(gd, True, False)
zp = os.path.join(out, f"{name}_gerbers.zip")
with zipfile.ZipFile(zp, "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted(os.listdir(gd)):
        z.write(os.path.join(gd, f), f)
# BOM (grouped by value+footprint) and CPL
groups = collections.OrderedDict()
cpl = []
for f in sorted(b.GetFootprints(), key=lambda f: f.GetReference()):
    r = f.GetReference()
    if r.startswith("H") and "MountingHole" in str(f.GetFPID().GetLibItemName()): continue
    key = (f.GetValue(), str(f.GetFPID().GetLibItemName()))
    groups.setdefault(key, []).append(r)
    p = f.GetPosition()
    cpl.append((r, round(pcbnew.ToMM(p.x), 3), round(-pcbnew.ToMM(p.y), 3), "Top" if f.GetLayer() == pcbnew.F_Cu else "Bottom", round(f.GetOrientationDegrees() % 360, 1)))
with open(os.path.join(out, f"{name}_BOM.csv"), "w", newline="") as fh:
    w = csv.writer(fh); w.writerow(["Comment", "Designator", "Footprint", "Quantity"])
    for (val, fp), refs in groups.items(): w.writerow([val, ",".join(refs), fp, len(refs)])
with open(os.path.join(out, f"{name}_CPL.csv"), "w", newline="") as fh:
    w = csv.writer(fh); w.writerow(["Designator", "Mid X", "Mid Y", "Layer", "Rotation"]); w.writerows(cpl)
print("gerbers", len(os.listdir(gd)), "BOM lines", len(groups), "parts", len(cpl))
