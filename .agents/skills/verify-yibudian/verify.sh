#!/usr/bin/env bash
# Drive 一步点 on a real test phone and keep the proof.
#   verify.sh doctor            is the phone worth driving? (read-only)
#   verify.sh send              one test send into 文件传输助手, with before/after screenshots and the log
#   verify.sh shot NAME         one screenshot, saved as NAME.png
#   verify.sh on                poll every 2 s instead of 30 s until cleanup
#   verify.sh cleanup           switch the Remote line back off if this run switched it on
# Route: the Remote line (phone polls our log server), so it runs the same on a GitHub machine.
# ADB fallback: set YB_SERIAL; doctor and shot then also work over USB. Sends never go over ADB.
# Env: YB_ADMIN_TOKEN (required, never printed), YB_SERVER, YB_PHONE (default: the 9X),
#      YB_EVIDENCE (default /tmp/evidence, the folder the agent workflows attach to the PR).
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../../.." && pwd)
YB="$ROOT/build/yb.py"
PHONE=${YB_PHONE:-8ca8a42dc5fbg2}   # the 9X inside the 一步点 APK (inside AutoX it is c97b0bc3a0aag2)
EV=${YB_EVIDENCE:-/tmp/evidence}
RUN=${YB_RUN:-$(date +%Y%m%d-%H%M%S)}
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$EV"

die() { echo "FAIL: $*"; exit 1; }
yb() { (cd "$WORK" && python3 "$YB" "$PHONE" "$@"); }

to_png() {   # $1 jpg in, $2 png out; prints the file it wrote (a .jpg when no converter exists)
  if command -v sips >/dev/null; then sips -s format png "$1" --out "$2" >/dev/null && echo "$2"
  elif command -v convert >/dev/null; then convert "$1" "$2" && echo "$2"
  else cp "$1" "${2%.png}.jpg" && echo "${2%.png}.jpg"; fi
}

need() {
  [ -f "$YB" ] || die "build/yb.py missing (it lands with PR 13, the Remote line)"
  [ -n "${YB_ADMIN_TOKEN:-}" ] || die "YB_ADMIN_TOKEN not set (local: source the Galaxy .env; GitHub: a repo secret)"
}

line_live() {   # the phone asked the server within the last 60 s
  local s; s=$(yb state) || return 1
  echo "$s"
  echo "$s" | grep -qE '上次来问：[0-9]+ 秒前' || return 1
  local ago; ago=$(echo "$s" | sed -nE 's/.*上次来问：([0-9]+) 秒前.*/\1/p' | head -1)   # -n/p: state has other lines too
  [ "$ago" -le 60 ]
}

doctor() {
  need
  echo "== Remote line, phone $PHONE"
  if ! line_live; then
    if [ -n "${YB_SERIAL:-}" ]; then adb_doctor; fi
    die "the phone is not polling. The server records polls only after 'verify.sh on' was run once for this phone id. Otherwise on the phone: 一步点 running (0.33+), both its accessibility services on, network on, storage not full. Then: verify.sh doctor"
  fi
  echo "== info"
  local i; i=$(yb info) || die "info failed: $i"
  echo "$i"
  echo "$i" | grep -q '无障碍=连着' || die "accessibility not connected on the phone"
  echo "$i" > "$EV/${RUN}_info.txt"
  echo "$i" | grep -qE '微信屏=(空白|没看到微信)' && echo "WARN: 一步点 cannot read WeChat's screen right now; a send will FAIL (the WeChat 8.0.81 bug) unless WeChat is open and readable"
  [ -n "${YB_SERIAL:-}" ] && adb_doctor
  echo "OK: worth driving"
}

adb_attached() { [ -n "${YB_SERIAL:-}" ] && adb devices | grep -q "^${YB_SERIAL}[[:space:]]*device"; }

adb_doctor() {
  echo "== ADB $YB_SERIAL"
  adb_attached || { echo "ADB: phone not attached (check: system_profiler SPUSBHostDataType)"; return 1; }
  adb -s "$YB_SERIAL" shell dumpsys package com.yibudian.app | grep -m1 versionName
  adb -s "$YB_SERIAL" shell dumpsys package com.tencent.mm | grep -m1 versionName
  adb -s "$YB_SERIAL" shell tail -5 /sdcard/Download/yibudian.log
}

shot() {   # $1 name
  local name=$1
  if adb_attached; then
    adb -s "$YB_SERIAL" exec-out screencap -p > "$EV/${RUN}_$name.png" && echo "$EV/${RUN}_$name.png" && return 0
  fi
  local out; out=$(yb shot) || { echo "$out"; return 1; }
  local jpg; jpg=$(ls "$WORK"/shot_*.jpg 2>/dev/null | head -1)
  [ -n "$jpg" ] || { echo "$out"; return 1; }
  to_png "$jpg" "$EV/${RUN}_$name.png" || return 1
  rm -f "$jpg"
}

send() {
  need
  line_live >/dev/null || die "Remote line not live; run verify.sh doctor"
  shot before || die "before screenshot failed (first shot of a run waits for 允许 on the phone)"
  echo "== send-test"
  local r rc; r=$(yb send-test); rc=$?
  echo "$r" | tee "$EV/${RUN}_send.txt"
  sleep 2
  shot after || echo "after screenshot failed"
  yb logs 40 > "$EV/${RUN}_log.txt" 2>&1
  [ $rc -eq 0 ] && echo "$r" | grep -q '^出现 ' || die "no sticker appeared (see $EV/${RUN}_send.txt)"
  echo "PASS: one sticker appeared in 文件传输助手. Proof in $EV/${RUN}_*"
}

cleanup() {
  need
  if [ -f "$EV/.line_on_by_verify" ]; then yb off; rm -f "$EV/.line_on_by_verify"; fi
  echo "cleanup done; proof kept in $EV"
}

case "${1:-}" in
  doctor) doctor ;;
  send) send ;;
  shot) need; shot "${2:-shot}" ;;
  on) need; yb on && touch "$EV/.line_on_by_verify" ;;
  cleanup) cleanup ;;
  *) sed -n 2,11p "$0"; exit 2 ;;
esac
