#!/bin/bash
# usage: finish3.sh <tag>  -> apply SES, fix GND islands, DRC summary (files in run_<tag>)
set -e
D="$(cd "$(dirname "$0")" && pwd)"; R="$D/run_$1"; cd "$R"
python3 ../../tools/apply_ses.py b.kicad_pcb b.ses r1.kicad_pcb | tail -1
python3 ../../tools/fix_islands.py r1.kicad_pcb r2.kicad_pcb | tail -2
cp b.kicad_pro r2.kicad_pro
python3 - <<P
import pcbnew
b=pcbnew.LoadBoard("r2.kicad_pcb")
pcbnew.WriteDRCReport(b,"drc.txt",pcbnew.EDA_UNITS_MILLIMETRES,True)
P
grep -E "^\[" drc.txt | sed -E 's/^\[([a-z_]+)\].*/\1/' | sort | uniq -c
grep -E "unconnected" drc.txt | head -0
