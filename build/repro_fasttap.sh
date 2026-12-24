#!/bin/bash
# 重现客户第 27 条：一个手指点群、马上点圆，「聊天页还没开好」这一下不发。
# 跑法：repro_fasttap.sh <delay_ms> <名字> [次数]
# 状态记在 OUT/.state（chat|list）：每次先保证在聊天列表，再点「文件传输助手」这一行，delay 毫秒后点圆心。
set -u
SER=${YB_SERIAL:-TEST_DEVICE_SERIAL}
D=${1:-100}; NAME=${2:-t$D}; N=${3:-1}
OUT=$HOME/project/Galaxy/Project/deal/evidence/verify/repro_fasttap_1129
LOG=/sdcard/Download/yibudian.log
ST=$OUT/.state
a(){ adb -s "$SER" "$@"; }
for i in $(seq 1 $N); do
  if [ "$(cat $ST 2>/dev/null)" = chat ]; then a shell input keyevent 4; a shell sleep 0.8; fi
  n=$(a shell "wc -l < $LOG" | tr -d '\r ')
  a shell "input tap 540 ${ROW_Y:-320}; sleep 0.$(printf %03d $D); input tap 536 1030"
  echo chat > $ST
  a shell sleep 2.5
  a shell "tail -n +$((n+1)) $LOG" | grep -v 回传成功 | sed "s/^/$NAME#$i /" | tee -a "$OUT/repro_runs.log" | cut -c1-170
  a exec-out screencap -p > "$OUT/${NAME}_$i.png"
done
