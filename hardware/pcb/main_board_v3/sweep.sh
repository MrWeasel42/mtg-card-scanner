#!/bin/bash
# usage: sweep.sh ATT W1 W2 ... ; for each W step H down from 92 until compaction fails; log feasible sizes
ATT=$1; shift
for W in "$@"; do
  for H in $(seq 92 -2 56); do
    out=$(ATT=$ATT BW=$W BH=$H OUTP=/tmp/sw_${ATT}_${W}_${H}.kicad_pcb python3 build.py 2>&1 | grep -E "compact|FAILED")
    if echo "$out" | grep -q FAILED; then echo "ATT=$ATT W=$W: min feasible H=$((H+2))  (fail at $H)" >> sweep/result.txt; break; fi
    rm -f /tmp/sw_${ATT}_${W}_${H}.kicad_pcb /tmp/sw_${ATT}_${W}_${H}.kicad_prl /tmp/sw_${ATT}_${W}_${H}.kicad_pro
  done
done
