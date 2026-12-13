#!/bin/bash
# usage: render.sh board.kicad_pcb out.png "layers" [width]
kicad-cli pcb export svg --page-size-mode 2 --exclude-drawing-sheet -l "$3" -o /tmp/r.svg "$1" >/dev/null 2>&1
rsvg-convert -w ${4:-1600} -b white /tmp/r.svg -o "$2"
