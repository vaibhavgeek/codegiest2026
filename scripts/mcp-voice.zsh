#!/bin/zsh
set -eu
if [[ -z "${CARTESIA_API_KEY:-}" ]]; then
  read -rs 'CARTESIA_API_KEY?Cartesia API key (hidden): '
  print
fi
[[ -n "$CARTESIA_API_KEY" ]] || exit 1
if [[ "${1:-}" == --report ]]; then
  shift
  voice_key="$CARTESIA_API_KEY"
  unset CARTESIA_API_KEY
  print -r -- "$voice_key" | node scripts/report-voice.cjs "$@"
  exit
fi
export CARTESIA_API_KEY
if [[ "${1:-}" == --demo ]]; then
  shift
  exec node agent/mcp/demo.cjs --from-demo "$@"
fi
if [[ "${1:-}" == --web ]]; then
  export AMAGENT_SONNET=1
  exec node agent/mcp/http.cjs
fi
exec node agent/mcp/demo.cjs "$@"
