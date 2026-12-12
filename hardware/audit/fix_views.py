"""Find steps whose new parts are mostly hidden, and search for a better camera (and blockers to hide)."""
import os, sys, json, math, itertools
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assembly"))
from asm_engine import *
import steps2
from steps2 import STEPS
import render_guide2_lib as R
