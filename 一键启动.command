#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

export PATH="$SCRIPT_DIR/.runtime/node/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

NODE_BIN=""
if [[ -x "$SCRIPT_DIR/.runtime/node/bin/node" ]]; then
  NODE_BIN="$SCRIPT_DIR/.runtime/node/bin/node"
elif command -v node >/dev/null 2>&1; then
  NODE_BIN="$(command -v node)"
fi

if [[ -z "$NODE_BIN" ]]; then
  echo ""
  echo "[错误] 未检测到 Node.js 环境！"
  echo "请先安装 Node.js 22 LTS（https://nodejs.org/ 或 brew install node），然后重新双击本脚本。"
  echo ""
  read -r -p "按回车键退出..."
  exit 1
fi

if [[ ! -f "$SCRIPT_DIR/out/server.js" ]]; then
  echo "[提示] 正在编译项目..."
  npm run build
fi

PORT="${PORT:-3001}"
echo ""
echo "===================================================="
echo "  中南林业科技大学 · 平安打卡控制台 (v2.0.0)"
echo "  地址：http://127.0.0.1:${PORT}/"
echo "  提示：按 Ctrl+C 停止服务；已在页面开启 LaunchAgent"
echo "        系统定时任务后，关闭本终端仍会按时自动打卡。"
echo "===================================================="
echo ""

(
  for _ in $(seq 1 30); do
    if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
      open "http://127.0.0.1:${PORT}/" >/dev/null 2>&1 || true
      break
    fi
    sleep 0.3
  done
) &

exec "$NODE_BIN" "$SCRIPT_DIR/out/server.js"
