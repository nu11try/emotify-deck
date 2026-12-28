#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$(realpath -- "$0")")"
args=(--class=emotify-deck)
if [[ "${XDG_CURRENT_DESKTOP:-}" == *gamescope* || -n "${GAMESCOPE_WAYLAND_DISPLAY:-}" || "${SteamDeck:-}" == 1 || "${1:-}" == --deck ]]; then
  args+=(--deck)
  # Steam's GTK input method opens the OSK when an editable field gains focus.
  # Apply the built-in context to Emotify only. Steam + X still belongs to Steam.
  export GTK_IM_MODULE=gtk-im-context-simple
fi
exec "$PWD/runtime/emotify-deck" "${args[@]}"
