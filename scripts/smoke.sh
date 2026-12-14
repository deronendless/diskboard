#!/bin/sh
# 冒烟测试：用演示模式启动打包好的程序，确认接口能用、危险操作被拦住，然后退出
# 用法：scripts/smoke.sh dist/diskboard
set -eu
BIN=${1:-dist/diskboard}
PORT=$((40000 + $$ % 20000))
LOG=$(mktemp)
DISKBOARD_DEMO=1 DISKBOARD_NO_OPEN=1 DISKBOARD_PORT=$PORT DISKBOARD_TOKEN=smoke "$BIN" >"$LOG" 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null || true; rm -f "$LOG"' EXIT
i=0
until curl -fs -o /dev/null "http://127.0.0.1:$PORT/"; do
  i=$((i + 1))
  [ $i -gt 40 ] && { echo "启动超时"; cat "$LOG"; exit 1; }
  sleep 0.5
done
STATE=$(curl -fs -H 'x-diskboard-token: smoke' "http://127.0.0.1:$PORT/api/state")
echo "$STATE" | grep -q '"demo":true' || { echo "state 异常：$STATE"; exit 1; }
CODE=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/state")
[ "$CODE" = 401 ] || { echo "不带令牌应返回 401，实际 $CODE"; exit 1; }
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'x-diskboard-token: smoke' "http://127.0.0.1:$PORT/api/scan")
[ "$CODE" = 403 ] || { echo "演示模式下扫描应返回 403，实际 $CODE"; exit 1; }
curl -fs -X POST -H 'x-diskboard-token: smoke' "http://127.0.0.1:$PORT/api/shutdown" >/dev/null
echo "冒烟测试通过：$BIN"
