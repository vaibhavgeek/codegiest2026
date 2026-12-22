#!/bin/zsh
set -eu
node scripts/jira-login.cjs check "$@"
if [[ ! -t 0 ]]; then
  print -u2 'Sign in to Jira from an interactive terminal. Never enter an API token in chat.'
  exit 1
fi
export AMAGENT_REMEMBER=0
if [[ "$(uname -s)" == Darwin ]]; then
  read -r 'answer?Remember this Jira session in macOS Keychain? [Y/n] '
  if [[ "${answer:l}" != n && "${answer:l}" != no ]]; then export AMAGENT_REMEMBER=1; fi
fi
if [[ "$AMAGENT_REMEMBER" == 0 && $# -eq 0 ]]; then
  print -u2 'For a one-time sign-in use npm run jira:login -- RUN_ID.'
  exit 1
fi
if [[ -n "${AMAGENT_OAUTH_CLIENT_ID:-}" || -n "${AMAGENT_OAUTH_CLIENT_SECRET:-}" ]] ||
   node -e 'const s=require("./agent/jira-session.cjs");process.exit(s.application(process.env.AMAGENT_JIRA_SITE||s.defaultSite,process.env)?0:1)'; then
  exec node scripts/jira-login.cjs oauth "$@"
fi
# Personal development CLI only. The token stays off the command line and out of MCP.
unset AMAGENT_OAUTH_CLIENT_SECRET
email="${AMAGENT_JIRA_EMAIL:-}"
token=""
unset AMAGENT_JIRA_EMAIL AMAGENT_JIRA_TOKEN
if [[ -z "$token" ]]; then
  url=https://id.atlassian.com/manage-profile/security/api-tokens
  print "Sign in to Atlassian and use your personal Jira API token. $url"
  if [[ "$(uname -s)" == Darwin ]]; then open "$url" || true; fi
fi
if [[ -z "$email" ]]; then read -r 'email?Atlassian account email: '; fi
if [[ -z "$token" ]]; then
  read -rs 'token?Personal API token (hidden, never use your password): '
  print
fi
{ print -r -- "$email"; print -r -- "$token" } | node scripts/jira-login.cjs operator "$@"
