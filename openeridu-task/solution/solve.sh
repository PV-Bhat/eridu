#!/bin/sh
# Reference solution: the scripted StewardCastle bot. No model calls.
set -eu
python /opt/openeridu/entrypoint.py --mode bot --team-sizes track --out /workspace/run
