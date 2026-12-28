#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$(realpath -- "$0")")"
args=()
if [[ "${XDG_CURRENT_DESKTOP:-}" == *gamescope* || -n "${GAMESCOPE_WAYLAND_DISPLAY:-}" || "${SteamDeck:-}" == 1 || "${1:-}" == --deck ]]; then
  args+=(--deck)
fi
exec "$PWD/runtime/emotify-deck" --class=emotify-deck "${args[@]}"
