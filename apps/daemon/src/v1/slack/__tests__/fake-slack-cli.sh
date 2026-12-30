#!/bin/sh
# A stand-in for Slack's command-line tool: it says what version 4.17.0 says and
# reaches nothing. Files beside it steer it (mode) and tell what was asked of it.
here=$(dirname "$0")
mode=$(cat "$here/mode" 2>/dev/null)
printf '%s\n' "$*" >>"$here/calls"
# Only what a test asks about: the rest of the environment may hold anybody's secrets.
{
  printf 'HOME=%s\nSLACK_DISABLE_TELEMETRY=%s\nSLACK_SKIP_UPDATE=%s\n' "$HOME" "$SLACK_DISABLE_TELEMETRY" "$SLACK_SKIP_UPDATE"
  printf 'app token given: %s\nbot token given: %s\n' "${SLACK_APP_TOKEN:+yes}." "${SLACK_BOT_TOKEN:+yes}."
} >"$here/env"
config=
before=
for word in "$@"; do
  [ "$before" = --config-dir ] && config=$word
  before=$word
done

# The real one makes the file at any call, signed in or not.
[ -f "$config/credentials.json" ] || printf '{}' >"$config/credentials.json"

fail() {
  printf 'Check %s/logs/slack-debug.log for error logs\n\n🚫 %s (%s)\n' "$config" "$1" "$2" >&2
  exit 1
}

case "$1 $2" in
'login --no-prompt')
  [ "$mode" = offline ] && fail 'HTTP request failed' http_request_failed
  printf '\n📋 Run the following slash command in any Slack channel or DM\n   This will open a modal with user permissions for you to approve\n   Once approved, a challenge code will be generated in Slack\n\n/slackauthticket ISQWLiZT0OtMLO3YWNTJO0\n\n'
  ;;
'login --ticket')
  # A code sent before Confirm was pressed: the tool ends well and signs nobody in.
  [ "$5" = notready1 ] && exit 0
  [ "$5" = eXaMpLe1 ] || fail 'The challenge code is invalid' invalid_challenge
  printf '{"T1":{"token":"xoxe.xoxp-1-signin","refresh_token":"xoxe-1-signin","exp":4070908800}}' >"$config/credentials.json"
  printf "\n🔑 You've successfully authenticated!\n"
  ;;
'auth list')
  if grep -q token "$config/credentials.json"; then
    printf '\nacme (Team ID: %s)\nUser ID: UOWNER\nLast Updated: 2026-12-30 15:00:00 +05:00\nAuthorization Level: Workspace\n\n' "$([ "$mode" = org ] && echo E1 || echo T1)"
  else
    printf '\nYou are not logged in to any Slack accounts\n\n'
  fi
  ;;
'deploy --team')
  [ "$mode" = limit ] && fail 'Your workspace has reached the limit' service_limits_exceeded
  printf '\n📚 App Manifest\n   Creating app manifest for "Geniro" in "Acme"\n'
  printf '{"apps":{"T1":{"app_id":"A1","team_id":"T1"}}}' >.slack/apps.json
  printf '\n🏠 App Install\n   Installing "Geniro" app to "Acme"\n'
  [ -f "$here/hold" ] && sleep "$(cat "$here/hold")"
  [ "${mode#refused}" != "$mode" ] && fail 'You may not install this' restricted_action
  if [ "$mode" = approval ]; then
    printf '\n🔔 Your request to install the app is pending\n'
    exit 0
  fi
  SLACK_APP_TOKEN=${SLACK_APP_TOKEN:-xapp-1-A1-0000000000-fakefakefake}
  SLACK_BOT_TOKEN=${SLACK_BOT_TOKEN:-xoxb-0000000000-fakefakefake}
  export SLACK_APP_TOKEN SLACK_BOT_TOKEN
  hook=$(sed 's/.*"deploy":"\([^"]*\)".*/\1/' .slack/hooks.json)
  printf '   Finished in 1.2s\n\n📬 App Deploy\n   Running the command provided to the deploy hook\n'
  "$SHELL" -c "$hook" | tee -a "$config/logs.txt"
  ;;
'logout --all')
  [ "${mode%unrevoked}" != "$mode" ] && fail 'HTTP request failed' http_request_failed
  cp -R "$config/.." "$here/left"
  printf '{}' >"$config/credentials.json"
  touch "$here/signed-out"
  printf '\n🗑️ Authorization successfully revoked for acme\n'
  ;;
'app delete') ;;
*) fail 'Unknown command' unknown_command ;;
esac
