#!/usr/bin/env python3
"""Codex lifecycle hook wrapper for the memory skill."""
from pathlib import Path
import runpy
import sys

entrypoint = Path(__file__).absolute()
if entrypoint.is_symlink():
    entrypoint = entrypoint.resolve()
root = entrypoint.parents[1]
script = root / 'skills' / 'memory' / 'scripts' / 'memory.py'
sys.argv = [str(script), 'hook', *sys.argv[1:]]
runpy.run_path(str(script), run_name='__main__')
