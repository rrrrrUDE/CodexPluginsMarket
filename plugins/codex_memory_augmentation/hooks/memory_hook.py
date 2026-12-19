#!/usr/bin/env python3
"""Codex lifecycle hook wrapper for the memory skill."""
from pathlib import Path
import runpy
import sys

root = Path(__file__).resolve().parent.parent
script = root / 'skills' / 'memory' / 'scripts' / 'memory.py'
sys.argv = [str(script), 'hook', *sys.argv[1:]]
runpy.run_path(str(script), run_name='__main__')
