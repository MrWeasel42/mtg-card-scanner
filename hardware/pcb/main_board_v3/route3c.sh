#!/bin/bash
# usage: route3.sh <tag>   (board built to main_board_v3.kicad_pcb by build.py with env BW/BH) -> runs in dir run_<tag>
set -e
T="$1"; D="$(cd "$(dirname "$0")" && pwd)"; R="$D/run_$T"; mkdir -p "$R"; cd "$D"
cp "${SRC:-main_board_v3.kicad_pcb}" "$R/b.kicad_pcb"; cp "${PRO:-main_board_v3.kicad_pro}" "$R/b.kicad_pro" 2>/dev/null || true
cd "$R"
python3 - <<P
import pcbnew, os
b=pcbnew.LoadBoard("b.kicad_pcb")
assert pcbnew.ExportSpecctraDSN(b, os.path.abspath("b.dsn"))
P
rm -f b.ses
xvfb-run -a java -jar /tmp/fr/fr.jar -de b.dsn -do b.ses -mp ${2:-40} > fr.log 2>&1 || true
echo done-route >> fr.log
ls -la b.ses >> fr.log 2>&1 || true
