#!/usr/bin/env bash
# RentBill 公寓账单管理系统 · 服务控制脚本
# 用法：./credictl.sh {start|stop|restart|status|build|seed|logs}
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"
SERVER_DIR="$DIR/server"
CLIENT_DIR="$DIR/client"
LOG="$SERVER_DIR/data/server.log"
PIDFILE="$SERVER_DIR/data/server.pid"
PORT="$(grep -E '^PORT=' "$SERVER_DIR/.env" 2>/dev/null | tail -1 | cut -d= -f2 | tr -d '[:space:]')"
PORT="${PORT:-3200}"

find_pid() {
  local pid=""
  if [ -f "$PIDFILE" ]; then pid="$(cat "$PIDFILE" 2>/dev/null)"; fi
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then echo "$pid"; return 0; fi
  # 兜底：pid 文件缺失或过期时，按端口查找正在监听的本服务进程
  pid="$(pgrep -f "node src/index.js" 2>/dev/null | while read -r p; do
    if [ "$(readlink "/proc/$p/cwd" 2>/dev/null)" = "$SERVER_DIR" ]; then echo "$p"; break; fi
  done)"
  if [ -n "$pid" ]; then echo "$pid"; return 0; fi
  pid="$(ss -ltnp 2>/dev/null | grep ":$PORT " | sed -n 's/.*pid=\([0-9]*\).*/\1/p' | head -1)"
  [ -n "$pid" ] && { echo "$pid"; return 0; }
  return 1
}

is_running() {
  find_pid >/dev/null 2>&1
}

start() {
  local oldpid; oldpid="$(find_pid || true)"
  if [ -n "$oldpid" ]; then echo "RentBill 已在运行 (PID $oldpid, 端口 $PORT)"; echo "$oldpid" > "$PIDFILE"; return 0; fi
  mkdir -p "$SERVER_DIR/data"
  cd "$SERVER_DIR" || exit 1
  nohup node src/index.js >> "$LOG" 2>&1 &
  echo $! > "$PIDFILE"
  sleep 2
  if is_running; then echo "RentBill 已启动：http://127.0.0.1:$PORT (PID $(cat "$PIDFILE"))"; else echo "启动失败，请查看日志：$LOG"; tail -20 "$LOG"; return 1; fi
}

stop() {
  local pid; pid="$(find_pid || true)"
  if [ -n "$pid" ]; then
    kill "$pid" 2>/dev/null
    sleep 1
    kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null
    echo "RentBill 已停止 (PID $pid)"
  else
    echo "RentBill 未在运行"
  fi
  rm -f "$PIDFILE"
}

build() {
  cd "$CLIENT_DIR" || exit 1
  [ -d node_modules ] || npm install --no-audit --no-fund
  npm run build
}

seed() {
  cd "$SERVER_DIR" || exit 1
  node scripts/seed.js "$@"
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  restart) stop; start ;;
  status)
    pid="$(find_pid || true)"
    if [ -n "$pid" ]; then echo "运行中 (PID $pid, 端口 $PORT)"; else echo "未运行"; fi ;;
  build) build ;;
  seed) shift; seed "$@" ;;
  logs) tail -n 80 -f "$LOG" ;;
  *) echo "用法：$0 {start|stop|restart|status|build|seed|logs}"; exit 1 ;;
esac