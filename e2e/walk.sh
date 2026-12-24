#!/usr/bin/env bash
# A day of work in a real VS Code on a virtual screen: opens each kind of folder and does what a person does.
# Runs inside the container (user u1). EXT=the extension folder (built), PKG=the unpacked Rattle package.
# WALK_PLANT_LEFTOVER=1 starts a stray process in `close` and `close-real` after the window is closed: the run must then fail.
# Usage: walk.sh CASE...    CASE: new new-space new-umlaut type borrow contract goal single single-file nocompiler trust-off trust-on hostile offline close
set -u
EXT=${EXT:-$HOME/ext}; PKG=${RATTLE_PKG_DIR:-/pkg/rattle-x86_64-linux}
export SHOTS=${SHOTS:-$HOME/shots}; mkdir -p "$SHOTS" "$HOME/ws" "$HOME/shim-slow" "$HOME/shim-mark"
cd "$EXT"
cat > "$HOME/shim-slow/cargo-rattle" <<SH
#!/bin/bash
if [ "\$1" = prove ] && [ "\$2" != --help ]; then echo "     Proving (a slow stand-in)" >&2; sleep 70; fi
exec $PKG/cargo-rattle "\$@"
SH
for p in cargo-rattle antt; do
cat > "$HOME/shim-mark/$p" <<SH
#!/bin/bash
echo $p >> /tmp/shim-ran
exec $PKG/$p "\$@"
SH
done
chmod +x "$HOME"/shim-*/*
rm -rf "$HOME/.rattle"
newpkg() { # DIRNAME
  rm -rf "$HOME/ws/$1"; mkdir -p "$HOME/ws"; ( cd "$HOME/ws" && "$PKG/cargo-rattle" new "$1" --name "${2:-hello}" >/dev/null 2>&1 ); }
go() { # SUITE TARGET [ENV=VALUE...]
  local suite=$1 target=$2; shift 2
  ( export RATTLE_PKG="$PKG"; for kv in "$@"; do export "$kv"; done
    timeout 400 xvfb-run -a -s "-screen 0 2800x1700x24" node out/e2e/e2e/run.js "$suite" "$target" dark > "$HOME/walk-last.log" 2>&1
    grep -E "^WALK\||^e2e |rror|timed out|assert|SIG" "$HOME/walk-last.log" | head -80
    grep -q -E "${GO_OK:-^e2e $suite \(dark\): ok}" "$HOME/walk-last.log" ) || rc=1; }
rc=0
for c in "$@"; do
  echo "##### $c"
  case $c in
    new)         newpkg hello;            go walk-new "$HOME/ws/hello" ;;
    new-space)   newpkg "my proj" myproj; go walk-new "$HOME/ws/my proj" ;;
    new-umlaut)  newpkg "Übung größe" uebung; go walk-new "$HOME/ws/Übung größe" ;;
    type)        newpkg hello;            go walk-type "$HOME/ws/hello" ;;
    borrow)      newpkg hello;            go walk-borrow "$HOME/ws/hello" ;;
    contract)    newpkg hello;            go walk-contract "$HOME/ws/hello" ;;
    goal)        newpkg hello;            go walk-goal "$HOME/ws/hello" ;;
    single)      rm -rf "$HOME/ws/loose"; mkdir -p "$HOME/ws/loose"; printf 'fn main() {}\n' > "$HOME/ws/loose/loose.rt"; go walk-single "$HOME/ws/loose" ;;
    single-file) rm -rf "$HOME/ws/loose"; mkdir -p "$HOME/ws/loose"; printf 'fn main() {}\n' > "$HOME/ws/loose/loose.rt"; go walk-single "$HOME/ws/loose/loose.rt" WALK_FILE="$HOME/ws/loose/loose.rt" ;;
    nocompiler)  newpkg hello;            go walk-nocompiler "$HOME/ws/hello" RATTLE_PKG= ;;
    trust-off|trust-on)
      newpkg hello; mkdir -p "$HOME/ws/hello/.vscode"; rm -f /tmp/shim-ran
      printf '{"rattle.compilerPath": "%s"}\n' "$HOME/shim-mark" > "$HOME/ws/hello/.vscode/settings.json"
      if [ "$c" = trust-off ]; then go walk-trust "$HOME/ws/hello" TRUST=0 RATTLE_PKG_UNSET=1 RATTLE_PKG=; else go walk-trust "$HOME/ws/hello" RATTLE_PKG=; fi ;;
    hostile)     newpkg hello; mkdir -p "$HOME/shim-hostile"; cp "$EXT/e2e/shims/hostile/cargo-rattle" "$HOME/shim-hostile/cargo-rattle"; chmod +x "$HOME/shim-hostile/cargo-rattle"
                 ln -s /dev/zero "$HOME/ws/hello/src/zero.rt"; go walk-hostile "$HOME/ws/hello" RATTLE_PKG="$HOME/shim-hostile" ;;
    offline)     newpkg hello; rm -rf "$HOME/ws/dep"; ( cd "$HOME/ws" && "$PKG/cargo-rattle" new dep --name dep --lib >/dev/null 2>&1 && cd dep && "$PKG/cargo-rattle" pack . >/dev/null 2>&1 )
                 ( cd "$HOME/ws/hello" && "$PKG/cargo-rattle" add "file://$HOME/ws/dep/dep-0.1.0.zip" >/dev/null 2>&1 && sed -i "s#file://$HOME/ws/dep/dep-0.1.0.zip#https://example.invalid/dep-0.1.0.zip#" Rattle.json )
                 go walk-offline "$HOME/ws/hello" ;;
    close-real)  newpkg hello
                 # The window is closed on purpose, so the run ends without an "ok" line. What decides: the window got as far as
                 # the running compiler (the line below), and no process of the package is left once it is closed.
                 GO_OK='^WALK\|close-real\|during\|' go walk-close-real "$HOME/ws/hello"
                 [ -n "${WALK_PLANT_LEFTOVER:-}" ] && { setsid bash -c 'exec -a cargo-rattle sleep 70' > /dev/null 2>&1 & }
                 sleep 2; left=$(ps -eo pid,pgid,args | grep -E 'cargo-rattle|/rattle |/antt |rattle_format' | grep -v -E 'grep|ps -eo' | grep -c .)
                 echo "left behind (real compiler): $left"; [ "$left" = 0 ] || rc=1
                 [ -n "${WALK_PLANT_LEFTOVER:-}" ] && pkill -f 'cargo-rattle 70' ;;
    close)       newpkg hello
                 # Same: the closed window ends the run without an "ok" line. It has to get as far as the slow prove, and the
                 # number of processes of that prove that are left is the verdict.
                 GO_OK='^WALK\|close\|before-close\|' go walk-close "$HOME/ws/hello" RATTLE_PKG="$HOME/shim-slow"
                 [ -n "${WALK_PLANT_LEFTOVER:-}" ] && { setsid sleep 70 > /dev/null 2>&1 & }
                 sleep 2; left=$(pgrep -fc 'sleep 70'); echo "left behind: $left"; [ "$left" = 0 ] || rc=1
                 [ -n "${WALK_PLANT_LEFTOVER:-}" ] && pkill -f 'sleep 70' ;;
  esac
done
exit $rc
