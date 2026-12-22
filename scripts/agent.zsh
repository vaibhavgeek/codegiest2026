#!/bin/zsh
set -eu
if [[ "${1:-}" == publish || " $* " == *" --publish "* ]]; then
  email="${AMAGENT_JIRA_EMAIL:-}"
  token="${AMAGENT_JIRA_TOKEN:-}"
  if [[ -z "$email" ]]; then
    read -r 'email?Jira account email: '
  fi
  if [[ -z "$token" ]]; then
    read -rs 'token?Jira API token (hidden): '
    print
  fi
  unset AMAGENT_JIRA_TOKEN AMAGENT_JIRA_EMAIL
  { print -r -- "$email"; print -r -- "$token" } | node agent/cli.cjs "$@"
else
  exec node agent/cli.cjs "$@"
fi
