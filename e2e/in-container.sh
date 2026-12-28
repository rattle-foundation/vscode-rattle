#!/usr/bin/env bash
# Runs inside the container (user u1). ~/ext holds the extension folder; /pkg/rattle-x86_64-linux is the unpacked Rattle package.
# Usage: in-container.sh [SUITE:THEME ...]   (default: all)
set -u
PKG=${RATTLE_PKG_DIR:-/pkg/rattle-x86_64-linux}
export SHOTS=$HOME/shots
mkdir -p "$SHOTS" "$HOME/ws"
cd "$HOME/ext"

# stand-ins for a compiler, each a program of its own
mkdir -p "$HOME/shim-fmt" "$HOME/shim-nofmt" "$HOME/shim-nojson" "$HOME/shim-slow" "$HOME/shim-mark" "$HOME/oldpkg/std"
cat > "$HOME/shim-nojson/cargo-rattle" <<SH
#!/bin/bash
# a cargo-rattle whose prove has no --message-format, as the one of an older package
if [ "\$1" = prove ] && [ "\$2" = --help ]; then $PKG/cargo-rattle prove --help | grep -v message-format; exit 0; fi
exec $PKG/cargo-rattle "\$@"
SH
cat > "$HOME/shim-slow/cargo-rattle" <<SH
#!/bin/bash
# a proof that takes more than a minute
if [ "\$1" = prove ] && [ "\$2" != --help ]; then echo "     Proving (a slow stand-in)" >&2; sleep 70; fi
exec $PKG/cargo-rattle "\$@"
SH
cat > "$HOME/shim-fmt/cargo-rattle" <<SH
#!/bin/bash
# a cargo-rattle that lists fmt: its fmt --stdin takes trailing blanks off and refuses text with BAD_SYNTAX
if [ "\$1" = --help ]; then echo "usage: cargo rattle [-h] [--version]"; echo "  {build,run,check,prove,fmt,clean} ..."; exit 0; fi
if [ "\$1" = fmt ] && [ "\$2" = --stdin ]; then
  in=\$(cat)
  case "\$in" in *BAD_SYNTAX*) echo "error: <stdin>: line 2: syntax error (a stand-in)" >&2; exit 1;; esac
  printf '%s\n' "\$in" | sed 's/[ \t]*\$//'; exit 0
fi
exec $PKG/cargo-rattle "\$@"
SH
cat > "$HOME/shim-nofmt/cargo-rattle" <<SH
#!/bin/bash
# the help of a package without the command fmt
if [ "\$1" = --help ]; then $PKG/cargo-rattle --help | sed 's/fmt,//g'; exit 0; fi
exec $PKG/cargo-rattle "\$@"
SH
mkdir -p "$HOME/shim-wait"
cat > "$HOME/shim-wait/cargo-rattle" <<SH
#!/bin/bash
# a proof that waits before it starts, so that a test can write a file meanwhile; it reads the files first
if [ "\$1" = prove ] && [ "\$2" != --help ]; then $PKG/cargo-rattle "\$@"; e=\$?; sleep 15; exit \$e; fi
exec $PKG/cargo-rattle "\$@"
SH
for p in cargo-rattle antt; do
cat > "$HOME/shim-mark/$p" <<SH
#!/bin/bash
echo $p >> /tmp/shim-ran
exec $PKG/$p "\$@"
SH
done
printf '#!/bin/bash\necho rattle-lsp >> /tmp/shim-ran\nRATTLE_LSP_LOG=/dev/null exec "%s"\n' "$HOME/ext/e2e/shims/lsp/rattle-lsp" > "$HOME/shim-mark/rattle-lsp"
chmod +x "$HOME"/shim-*/*
touch "$HOME/oldpkg/rattle" "$HOME/oldpkg/build.sh"   # what a package of preview 1 holds: the compiler, std/ and build.sh

fresh() { # NAME SOURCE-WORKSPACE
  rm -rf "$HOME/ws/$1"; mkdir -p "$HOME/ws"
  if [ "$2" = - ]; then mkdir "$HOME/ws/$1"; else cp -r "$HOME/ext/e2e/workspaces/$2" "$HOME/ws/$1"; fi
}
anttproj() { printf '{"name": "goal", "mounts": {"std": "%s/lib"}}\n' "$PKG" > "$HOME/ws/$1/antt-project.json"; }

run() { # SUITE THEME WORKSPACE-NAME|none PKG [ENV=VALUE...]
  local suite=$1 theme=$2 ws=$3 pkg=$4; shift 4
  echo "== $suite ($theme)"
  rm -f /tmp/shim-ran
  local target=none; [ "$ws" != none ] && target="$HOME/ws/$ws"
  # the whole output is kept: a failure is read from it, and a run past its limit says so
  local log="$SHOTS/$suite-$theme.log" limit=${SUITE_LIMIT:-600} e=0 began=$SECONDS
  ( export RATTLE_PKG="$pkg"; for kv in "$@"; do export "$kv"; done
    exec timeout -k 10 "$limit" xvfb-run -a -s "-screen 0 2800x1700x24" node out/e2e/e2e/run.js "$suite" "$target" "$theme" ) > "$log" 2>&1 || e=$?
  grep -v -E "dbus|Fontconfig|libva|MESA|GLib|Gtk|Failed to fetch" "$log" | grep -E -A6 "^e2e |check diag|antt diagnostics|rror|expected|actual|timed out|assert|SIG" | head -40
  echo "$suite ($theme): $((SECONDS - began)) s of $limit s, exit $e"
  if [ $e != 0 ]; then
    [ $e = 124 ] && echo "TIME LIMIT: $suite ($theme) was stopped after $limit s"
    echo "FAILED; the end of $log:"
    grep -v -E "dbus|Fontconfig|libva|MESA|GLib|Gtk|^\s+at |getaddrinfo|errno|syscall|hostname|^\s+code:" "$log" | tail -40
    # a stopped run leaves its VS Code behind, which then writes into the next suite's workspace
    pkill -9 -f '\.vscode-test/vscode-' 2>/dev/null; sleep 2
  fi
  return $e
}

# A window that is not trusted, and the same window trusted: what each of them starts. The real VS Code binary, driven by keys.
trust() { # untrusted|trusted [ws]   ws: no compiler anywhere but the folder's own .vscode/settings.json, which must count in neither window
  local mode=$1 udd; udd=$(mktemp -d); mkdir -p "$udd/User"
  fresh a max-proved; rm -f /tmp/shim-ran /tmp/shim-ws-ran
  if [ "${2:-}" = ws ]; then
    mkdir -p "$HOME/shim-ws" "$HOME/ws/a/.vscode"
    for p in cargo-rattle antt; do printf '#!/bin/bash\necho %s >> /tmp/shim-ws-ran\nexec %s/%s "$@"\n' "$p" "$PKG" "$p" > "$HOME/shim-ws/$p"; done; printf '#!/bin/bash\necho rattle-lsp >> /tmp/shim-ws-ran\n' > "$HOME/shim-ws/rattle-lsp"; chmod +x "$HOME"/shim-ws/*
    printf '{"rattle.compilerPath": "%s", "rattle.anttPath": "%s/antt", "rattle.lsp.path": "%s/rattle-lsp"}\n' "$HOME/shim-ws" "$HOME/shim-ws" "$HOME/shim-ws" > "$HOME/ws/a/.vscode/settings.json"
  fi
  local flags="--no-sandbox --disable-gpu --disable-dev-shm-usage --force-device-scale-factor=2 --skip-welcome --skip-release-notes --disable-extensions"
  cat > "$udd/User/settings.json" <<JSON
{"rattle.lsp.enable": true, "workbench.colorTheme": "Default Dark Modern", "workbench.startupEditor": "none", "update.mode": "none", "telemetry.telemetryLevel": "off",
 "editor.minimap.enabled": false, "editor.fontSize": 15, "security.workspace.trust.enabled": true,
 "security.workspace.trust.startupPrompt": "never", "security.workspace.trust.banner": "never", "security.workspace.trust.emptyWindow": false, "chat.disableAIFeatures": true, "workbench.secondarySideBar.defaultVisibility": "hidden"}
JSON
  [ "$mode" = trusted ] && flags="$flags --disable-workspace-trust"
  local code; code=$(ls -d "$HOME"/ext/.vscode-test/vscode-linux-x64-*/code)
  echo "== $mode window"
  mkdir -p "$HOME/.rattle"; rm -rf "$HOME/.rattle/current"; [ "${2:-}" = ws ] || ln -s "$HOME/shim-mark" "$HOME/.rattle/current"   # VS Code takes PATH from the login shell, so the stand-ins go where the extension looks next
  ( xvfb-run -a -s "-screen 0 2800x1700x24" bash -c '
      "$0" --extensionDevelopmentPath="$1" --user-data-dir "$2" $3 "$4" "$4/src/main.rt" "$4/proofs/Lib.antt" >/dev/null 2>&1 &
      sleep 30
      xdotool mousemove 1200 500 click 1; sleep 1
      xdotool key ctrl+Home; xdotool type --delay 80 "// edit"; sleep 1; xdotool key ctrl+s; sleep 12
      import -window root "'"$SHOTS"'/first-'"$mode"'-window-dark.png"
      pkill -f vscode-linux 2>/dev/null; true' "$code" "$HOME/ext" "$udd" "$flags" "$HOME/ws/a" )
  rm -f "$HOME/.rattle/current"
  echo "programs started: $(cat /tmp/shim-ran /tmp/shim-ws-ran 2>/dev/null | sort -u | tr '\n' ' ')(none if empty)"
  if [ "${2:-}" = ws ]; then [ -e /tmp/shim-ws-ran ] && return 1; return 0; fi
  if [ "$mode" = untrusted ]; then [ -s /tmp/shim-ran ] && return 1; else grep -q cargo-rattle /tmp/shim-ran && grep -q rattle-lsp /tmp/shim-ran || return 1; fi
  return 0
}

want=("$@"); [ ${#want[@]} = 0 ] && want=(refused:dark refused:light proved:dark proved:light antt-goal:dark antt-goal:light check-error:dark empty:dark loose:dark no-compiler:dark no-json:dark old-package:dark slow:dark dirty:dark format-standin:dark format-none:dark format-real:dark functions:dark functions:light moved:dark touched:dark rattle-lsp:dark trust:dark trust-ws:dark)
rc=0
for w in "${want[@]}"; do
  s=${w%%:*}; t=${w##*:}
  case $s in
    refused)     fresh a max-refused;  run $s $t a "$PKG" ;;
    proved)      fresh a max-proved;   run $s $t a "$PKG" ;;
    antt-goal)   fresh a antt-goal; anttproj a; run $s $t a "$PKG" ;;
    check-error) fresh a max-proved;   run $s $t a "$PKG" ;;
    empty)       fresh a -;            run $s $t none "$PKG" ;;
    loose)       fresh a -; printf 'fn main() {}\n' > "$HOME/ws/a/loose.rt"; run $s $t a "$PKG" ;;
    no-compiler) fresh a max-proved;   run $s $t a "" ;;
    no-json)     fresh a max-refused;  run $s $t a "$HOME/shim-nojson" ;;
    old-package) fresh a max-proved;   run $s $t a "$HOME/oldpkg" ;;
    slow)        fresh a max-proved;   run $s $t a "$HOME/shim-slow" ;;
    dirty)       fresh a max-proved;   run $s $t a "$PKG" ;;
    functions)   fresh a max-proved; rm -rf "$HOME/ws/a/proofs" "$HOME/ws/a/target"; run $s $t a "$PKG" ;;
    moved)       fresh a max-proved;   run $s $t a "$HOME/shim-wait" ;;
    touched)     fresh a max-proved;   run $s $t a "$PKG" ;;
    format-standin) fresh a max-proved; run $s $t a "$HOME/shim-fmt" ;;
    format-none) fresh a max-proved;   run $s $t a "$HOME/shim-nofmt" ;;
    format-real) fresh a max-proved;   run $s $t a "$PKG" ;;
    rattle-lsp)  fresh a max-proved;   run $s $t a "" ;;
    trust)       trust untrusted; trust trusted ;;
    trust-ws)    trust untrusted ws; trust trusted ws ;;
  esac || rc=1
done
exit $rc
