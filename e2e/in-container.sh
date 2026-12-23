#!/usr/bin/env bash
# Runs inside the container, as an ordinary user. /ext is a copy of the extension folder with node_modules and dist,
# /pkg/rattle-x86_64-linux the unpacked Rattle package, /shots where the screenshots go.
set -u
export RATTLE_PKG=/pkg/rattle-x86_64-linux SHOTS=/shots
cd /ext
rm -rf /home/u1/ws && mkdir -p /home/u1/ws && cp -r e2e/workspaces/refused e2e/workspaces/proved e2e/workspaces/antt /home/u1/ws/
printf '{"name": "wrong", "mounts": {"std": "%s/lib"}}\n' "$RATTLE_PKG" > /home/u1/ws/antt/antt-project.json
rc=0
for s in refused proved antt; do
  echo "== $s"
  xvfb-run -a -s "-screen 0 1400x850x24" node out/e2e/e2e/run.js "/home/u1/ws/$s" "$s" 2>&1 | grep -v -E "dbus|ERROR:|Fontconfig|libva|gpu|GPU|MESA|libGL" | tail -40
  [ "${PIPESTATUS[0]}" = 0 ] || rc=1
done
exit $rc
