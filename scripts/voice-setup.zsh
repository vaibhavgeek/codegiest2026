#!/bin/zsh
set -eu
if [[ -x "$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node" ]]; then
  export PATH="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin:$PATH"
fi
if [[ "${1:-}" != '--local-only' ]]; then
  ./node_modules/.bin/forge whoami || ./node_modules/.bin/forge login
fi
read -rs 'voice_secret?Cartesia API key (hidden): '
print
print -r -- "$voice_secret" | node scripts/demo-voice.cjs "$@"
unset voice_secret
if [[ "${1:-}" == '--local-only' ]]; then
  npm run preview
else
  exec sh scripts/demo.sh "$@"
fi
