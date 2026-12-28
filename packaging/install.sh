#!/usr/bin/env bash
set -euo pipefail
source_dir=$(cd -- "$(dirname -- "$(realpath -- "$0")")" && pwd)
target="$HOME/Applications/EmotifyDeck"
entry="$HOME/.local/share/applications/local.emotify.deck.desktop"
if [[ $(uname -sm) != 'Linux x86_64' || $EUID -eq 0 ]]; then
  echo 'Запусти установщик под обычным пользователем Linux x86_64.' >&2
  exit 1
fi
if [[ ! -x "$source_dir/runtime/emotify-deck" || ! -f "$source_dir/runtime/resources/app/main.cjs" ]]; then
  echo 'Сначала распакуй весь архив в домашнюю папку.' >&2
  exit 1
fi
if [[ "$HOME" != /* || "$HOME" =~ [^/a-zA-Z0-9._-] ]]; then
  echo 'Для такого пути запусти run.sh прямо из распакованного архива.' >&2
  exit 1
fi
if [[ -L "$target" || -L "$entry" || ( -e "$target" && ! -f "$target/.emotify-deck" ) || ( -e "$entry" && ! -f "$target/.emotify-deck" ) ]]; then
  echo 'Путь установки или ярлык уже занят. Файлы не изменены.' >&2
  exit 1
fi
if [[ "$target" != "$source_dir" ]]; then
  mkdir -p -- "$HOME/Applications"
  if [[ ! -d "$target" ]]; then
    mkdir -- "$target"
    touch "$target/.emotify-deck"
  fi
  cp -a -- "$source_dir/runtime" "$source_dir/artwork" "$source_dir/run.sh" "$target/"
fi
chmod +x "$target/run.sh" "$target/runtime/emotify-deck"
mkdir -p -- "$(dirname -- "$entry")"
cat > "$entry" <<DESKTOP
#!$target/run.sh
[Desktop Entry]
Type=Application
Name=Emotify Deck
Comment=Голосовые комнаты и чат Emotify
Exec=$target/run.sh
Path=$target
Icon=$target/runtime/resources/app/icon.png
StartupWMClass=emotify-deck
Terminal=false
Categories=Network;Chat;Audio;
DESKTOP
chmod 755 "$entry"
echo "Установлено в $target"
if [[ ${1:-} == --steam ]]; then
  if ! command -v steamos-add-to-steam >/dev/null; then
    echo 'Добавь Emotify Deck из меню приложений вручную через Steam.'
    exit 0
  fi
  if grep -aFq -e "$target/run.sh" -e "$entry" "$HOME"/.local/share/Steam/userdata/*/config/shortcuts.vdf 2>/dev/null; then
    echo 'Ярлык уже есть в Steam.'
  else
    steamos-add-to-steam "$entry"
    echo 'Ярлык отправлен в Steam.'
  fi
fi
