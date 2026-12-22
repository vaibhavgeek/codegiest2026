#!/bin/sh
# Run interactively in the project directory, on a machine with Atlassian access.
set -eu
if ! node -e 'const [major,minor,patch]=process.versions.node.split(".").map(Number); process.exit(+( !((major===22 && minor*1000+patch>=23004)||(major===24 && minor*1000+patch>=22001)||major>26||(major===26&&minor*1000+patch>=12001))))'; then
  if [ -x "$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node" ]; then
    export PATH="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin:$PATH"
  fi
fi
case "${1:-}" in
  "") exec node agent/mcp/check.cjs ;;
  --login) exec node agent/mcp/check.cjs --login ;;
  --stdio) exec node agent/mcp/server.cjs --claude-project ;;
  --voice) shift
    if [ "$#" -eq 0 ]; then
      echo 'The project server uses CARTESIA_API_KEY from Claude Code. For an existing run, use npm run voice:report -- RUN_ID.'
      exec node agent/mcp/check.cjs
    fi
    exec zsh scripts/mcp-voice.zsh --demo "$@" ;;
  --check|--install-only|*.atlassian.net) ;;
  *) exec node agent/mcp/demo.cjs --from-demo "$@" ;;
esac
forge_cli="./node_modules/.bin/forge"
installer="$(dirname "$0")/jira-install.cjs"
if [ "${1:-}" = "--install-only" ]; then
  shift
  node "$installer" "$@"
  exit
fi
npm test
npm run build
if [ "${1:-}" = "--check" ]; then
  node --input-type=module -e "import {validate} from '@forge/manifest'; const result=await validate();if(!result.success){console.error(result.errors);process.exit(1)} console.log('Forge manifest valid')"
  exit
fi
"$forge_cli" whoami || "$forge_cli" login
if grep -q 'app/00000000-0000-0000-0000-000000000000' manifest.yml; then
  "$forge_cli" register AMAgent
  if grep -q 'app/00000000-0000-0000-0000-000000000000' manifest.yml; then
    echo 'Forge registration is incomplete.' >&2
    exit 1
  fi
fi
# forge deploy runs lint before packaging.
"$forge_cli" deploy --environment development --approve MAJOR_VERSION_RULE
node "$installer" "$@"
