#!/bin/bash
# Usage: route.sh <board_dir> <name>   e.g. route.sh main_board main_board
# place (build.py) -> DSN -> Freerouting (headless via Xvfb) -> apply SES -> DRC report
set -e
D="$(cd "$(dirname "$0")/.." && pwd)/$1"; N="$2"
cd "$D"
python3 build.py >/dev/null
python3 - <<P
import pcbnew, os
b=pcbnew.LoadBoard("$N.kicad_pcb")
assert pcbnew.ExportSpecctraDSN(b, os.path.abspath("$N.dsn"))
P
rm -f $N.ses
timeout 500 xvfb-run -a java -jar /tmp/fr/fr.jar -de $N.dsn -do $N.ses -mp ${3:-60} 2>&1 | grep -E "completed|improved|unrouted" || true
python3 ../tools/apply_ses.py $N.kicad_pcb $N.ses ${N}_routed.kicad_pcb
python3 - <<P
import pcbnew
b=pcbnew.LoadBoard("${N}_routed.kicad_pcb")
pcbnew.WriteDRCReport(b,"drc.txt",pcbnew.EDA_UNITS_MILLIMETRES,True)
P
grep -E "^\[" drc.txt | sed -E 's/^\[([a-z_]+)\].*/\1/' | sort | uniq -c
