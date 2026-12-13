#!/bin/bash
# Full pipeline: place -> DSN -> Freerouting (headless via Xvfb) -> apply -> DRC.
set -e
cd "$(dirname "$0")"
BW=${BW:-58} BH=${BH:-36} OUT=bin_board.kicad_pcb python3 build2.py >/dev/null
python3 - <<'P'
import pcbnew, os
b=pcbnew.LoadBoard("bin_board.kicad_pcb")
assert pcbnew.ExportSpecctraDSN(b, os.path.abspath("bin_board.dsn"))
P
rm -f bin_board.ses
timeout 280 xvfb-run -a java -jar /tmp/fr/fr.jar -de bin_board.dsn -do bin_board.ses -mp 40 2>&1 | grep -E "completed|improved" || true
python3 apply_ses.py bin_board.kicad_pcb bin_board.ses bin_board_routed.kicad_pcb
python3 - <<'P'
import pcbnew
b=pcbnew.LoadBoard("bin_board_routed.kicad_pcb")
pcbnew.WriteDRCReport(b,"drc.txt",pcbnew.EDA_UNITS_MILLIMETRES,True)
P
grep -E "^\[" drc.txt | sed -E 's/^\[([a-z_]+)\].*/\1/' | sort | uniq -c
