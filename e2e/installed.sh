#!/usr/bin/env bash
# The three README pictures, with the built .vsix installed into an ordinary VS Code (no --extensionDevelopmentPath), driven by keys.
# Usage: installed.sh THEME   (in the container; ~/rattle-0.1.0.vsix and ~/ext/.vscode-test hold the package and the VS Code)
set -u
THEME=${1:-dark}
PKG=${RATTLE_PKG_DIR:-/pkg/rattle-x86_64-linux}
CODE=$(ls -d "$HOME"/ext/.vscode-test/vscode-linux-x64-*/bin/code)
BASE=$HOME/inst; rm -rf "$BASE"; mkdir -p "$BASE/ext" "$BASE/udd/User" "$BASE/ws" "$HOME/shots"
mkdir -p "$HOME/.rattle"; rm -f "$HOME/.rattle/current"; ln -s "$PKG" "$HOME/.rattle/current"   # where the installer puts the compiler
timeout 120 "$CODE" --no-sandbox --extensions-dir "$BASE/ext" --user-data-dir "$BASE/udd" --install-extension "$HOME/rattle-0.1.0.vsix" 2>&1 | grep -v -E "dbus|Fontconfig" | tail -3
cat > "$BASE/udd/User/settings.json" <<JSON
{"workbench.colorTheme": "$([ "$THEME" = light ] && echo 'Default Light Modern' || echo 'Default Dark Modern')", "workbench.startupEditor": "none", "update.mode": "none",
 "telemetry.telemetryLevel": "off", "editor.minimap.enabled": false, "editor.fontSize": 15, "chat.disableAIFeatures": true,
 "workbench.secondarySideBar.defaultVisibility": "hidden", "security.workspace.trust.enabled": false, "window.title": "\${rootName}",
 "workbench.tips.enabled": false, "extensions.autoUpdate": false}
JSON
for w in max-refused max-proved; do rm -rf "$BASE/ws/$w"; done
mkdir -p "$BASE/ws/refused/max" "$BASE/ws/proved/max" "$BASE/ws/naturals"
cp -r "$HOME/ext/e2e/workspaces/max-refused/." "$BASE/ws/refused/max/"
cp -r "$HOME/ext/e2e/workspaces/max-proved/." "$BASE/ws/proved/max/"
cp -r "$HOME/ext/e2e/workspaces/antt-goal/." "$BASE/ws/naturals/"
printf '{"name": "naturals", "mounts": {"std": "%s/lib"}}\n' "$PKG" > "$BASE/ws/naturals/antt-project.json"
sed -i 's/"name": "max_refused"/"name": "max"/; s/"max_refused"/"max"/' "$BASE/ws/refused/max/Rattle.json"
sed -i 's/"name": "max_proved"/"name": "max"/; s/"max_proved"/"max"/' "$BASE/ws/proved/max/Rattle.json"

shot() { import -window root "$HOME/shots/installed-$1-$THEME.png"; }
palette() { xdotool key ctrl+shift+p; sleep 2; xdotool type --delay 60 "$1"; sleep 2; xdotool key Return; }
session() { # NAME FOLDER FILE STEPS...
  local name=$1 folder=$2 file=$3; shift 3
  timeout 200 xvfb-run -a -s "-screen 0 2800x1700x24" bash -c '
    "$0" --no-sandbox --disable-gpu --disable-dev-shm-usage --force-device-scale-factor=2 --extensions-dir "$1/ext" --user-data-dir "$1/udd" "$2" "$3" >/dev/null 2>&1 &
    sleep 30
    '"$(declare -f shot palette); THEME=$THEME; $*"'
    pkill -f vscode-linux 2>/dev/null; true' "$CODE" "$BASE" "$folder" "$file"
}
echo "== refused"
session refused "$BASE/ws/refused/max" "$BASE/ws/refused/max/src/main.rt" 'xdotool mousemove 1500 700 click 1; sleep 1; palette "Rattle: Prove the package"; sleep 25; xdotool key ctrl+shift+m; sleep 3; xdotool mousemove 1030 440; sleep 3; shot refused'
echo "== proved"
session proved "$BASE/ws/proved/max" "$BASE/ws/proved/max/src/main.rt" 'xdotool mousemove 1500 700 click 1; sleep 1; palette "Rattle: Prove the package"; sleep 25; xdotool key ctrl+shift+m; sleep 3; shot proved'
echo "== antt"
session antt "$BASE/ws/naturals" "$BASE/ws/naturals/src/Lib.antt" 'sleep 30; xdotool key ctrl+shift+m; sleep 3; xdotool mousemove 1230 790; sleep 4; shot antt'
