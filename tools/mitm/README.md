# OpenId 自动抓取 — mitmproxy 代理方案

基于 mitmproxy 的微信小程序 OpenId 抓取工具。

## 内置 mitmproxy

本应用已内置 mitmproxy Windows 独立版，位于 `tools/mitmproxy/`：

- `bin/mitmdump.exe` — 命令行模式（默认，快速）
- `bin/mitmweb.exe` — Web 界面模式（调试用）
- `bin/mitmproxy.exe` — 终端交互模式（Windows 下不推荐）

用户无需手动安装 mitmproxy。

## 完整包目录结构

```
CSUFT-平安打卡.exe          ← 主程序
使用说明.txt
tools/
  mitm/
    openid-capture-addon.py   ← 代理抓包脚本
    README.md
  mitmproxy/
    bin/
      mitmdump.exe            ← 默认快速抓包
      mitmweb.exe             ← 可选 Web 面板
      mitmproxy.exe
      _internal/              ← 运行时依赖（勿删除）
```

CSUFT-平安打卡.exe 与 tools 文件夹必须放在同一目录。

## 快速开始

### 1. 启动抓包代理

**程序自动启动（推荐）：**

点击应用中的"开始抓取"，程序默认使用 `mitmdump` 启动代理（快速模式，无 Web UI），
并通过环境变量 `CSUFT_OPENID_CAPTURE_FILE` 将输出路径指向用户数据目录：

```
%APPDATA%/CSUFT平安打卡/mitm/captured-openids.jsonl
```

无需管理员权限即可写入。

**手动启动 — 快速模式（默认）：**

```bash
tools\mitmproxy\bin\mitmdump.exe --listen-port 8888 --set block_global=false -s tools\mitm\openid-capture-addon.py
```

**手动启动 — 面板调试模式：**

```bash
tools\mitmproxy\bin\mitmweb.exe --listen-port 8888 --web-port 8889 --set block_global=false -s tools\mitm\openid-capture-addon.py
```

手动运行时（没有环境变量），抓取结果写入脚本同目录的 `captured-openids.jsonl`。

### 2. 安装证书

点击"开始抓取"后，软件自动：
1. 启动 mitmdump 代理（快速模式）
2. 设置系统代理 → `127.0.0.1:8888`
3. 打开浏览器访问 http://mitm.it

用户只需在浏览器页面选择 **Windows**，下载并安装证书。

**Windows**：双击 `.cer` 文件 → 安装到"受信任的根证书颁发机构"

如果自动设置代理失败，请手动操作：
| 平台 | 方法 |
|---|---|
| Windows 微信 | 系统代理 → `127.0.0.1:8888` |
| Android 手机 | Wi-Fi → 代理 → 手动 → `电脑 IP:8888` |

### 3. 抓取

1. 打开微信 → 进入小程序
2. 退出登录（如已登录）
3. 重新登录
4. OpenId 自动写入输出文件

### 4. 清理

抓取完成后软件自动：
- 停止抓包代理
- 恢复系统代理设置
- 可选：手动删除 mitmproxy 证书

## 可选：Web 面板

应用中点击"打开 mitmweb 面板（可选）"按钮，启动带 Web UI 的代理模式。

- 代理地址: `127.0.0.1:8888`
- Web UI: `http://127.0.0.1:8889`
- 注意: Web 面板模式启动较慢，仅供调试或需要查看流量的场景使用

## 输出格式

`captured-openids.jsonl`：

```json
{"timestamp":"2026-06-26T21:00:00","source":"response_body","url":"https://simp.csuft.edu.cn/...","candidateOpenId":"oXXXX...","matchedField":"openid"}
```

URL 中的敏感参数（openid/token/code/session/key 等）会自动脱敏。

## 安全提示

- 抓包只用于一次性获取 OpenId
- 抓取完成后必须关闭系统代理
- 不要把代理暴露到公网
- 不要上传抓包数据
