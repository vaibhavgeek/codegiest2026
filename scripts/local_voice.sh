#!/bin/sh
set -eu
python_bin="${AMAGENT_PYTHON:-$HOME/.local/share/uv/tools/whisperx/bin/python}"
if [ ! -x "$python_bin" ]; then python_bin=python3; fi
exec "$python_bin" scripts/local_voice.py "$@"
