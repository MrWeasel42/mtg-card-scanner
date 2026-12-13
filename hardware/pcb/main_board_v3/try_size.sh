#!/bin/bash
# try_size.sh W H [out]  -> builds forced, prints courtyard/overlap count
W=$1; H=$2; O=${3:-/tmp/ts_${1}x${2}.kicad_pcb}
HALO=${HALO:-0} EXTRA=C34,C35 FORCE=1 ATT=0 BW=$W BH=$H OUTP=$O python3 build.py 2>&1 | grep -E "could not|Error|Trace" | head -3
cp pro_D.json ${O%.kicad_pcb}.kicad_pro
python3 - $O <<'P' 2>&1 | grep -v swig
import pcbnew,sys
b=pcbnew.LoadBoard(sys.argv[1]); pcbnew.WriteDRCReport(b,sys.argv[1]+".drc",pcbnew.EDA_UNITS_MILLIMETRES,True)
P
echo "$W x $H: courtyard $(grep -c '^\[courtyards_overlap' $O.drc)  hole/clear $(grep -cE '^\[(hole_clearance|clearance|holes_co_located)' $O.drc)"
