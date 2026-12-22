#!/bin/zsh
set -eu
if [[ ! -t 0 || "$(uname -s)" != Darwin ]]; then
  print -u2 'For non-interactive setup supply AMAGENT_OAUTH_CLIENT_ID and AMAGENT_OAUTH_CLIENT_SECRET in the MCP server environment.'
  exit 1
fi
print 'AMAgent · https://developer.atlassian.com/console/myapps/'
print 'OAuth 2.0 (3LO) callback  http://localhost:4389/jira/callback'
print 'Jira API classic scopes  read:jira-work  write:jira-work  read:jira-user'
read -r 'client_id?OAuth client ID: '
read -rs 'secret?OAuth client secret (hidden): '
print
{ print -r -- "$client_id"; print -r -- "$secret" } | node scripts/jira-login.cjs setup
