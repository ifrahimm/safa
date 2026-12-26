#!/bin/bash
# Launcher for safa-agent, installed alongside the agent binary by
# the ifrahimm/safa Homebrew formula so that `brew services` runs the
# agent with the user's configuration.
#
# Sources environment variables (KEY, TOKEN, HUB_URL, ...) from Homebrew's
# per-service env file (with fallback to the legacy config path), then
# executes the safa-agent binary located in the same directory as this script.

if [ -n "${XDG_CONFIG_HOME-}" ]; then
  SAFA_USER_CONFIG_HOME="$XDG_CONFIG_HOME/homebrew"
elif [ -n "${HOMEBREW_XDG_CONFIG_HOME-}" ]; then
  SAFA_USER_CONFIG_HOME="$HOMEBREW_XDG_CONFIG_HOME/homebrew"
else
  SAFA_USER_CONFIG_HOME="$HOME/.homebrew"
fi
ENV_FILE="$SAFA_USER_CONFIG_HOME/services/safa-agent.env"
if [ ! -f "$ENV_FILE" ]; then
  ENV_FILE="$HOME/.config/safa/safa-agent.env"
fi

# Export all variables defined in the env file.
set -a
if [ -f "$ENV_FILE" ]; then
  # shellcheck disable=SC1090
  source "$ENV_FILE"
fi
set +a

exec "$(dirname "$0")/safa-agent" "$@"
