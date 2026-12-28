# 平安打卡 · Electron 桌面客户端（`desktop-electron` 分支）

[实机演示](#实机演示) · [差异说明](#本分支相比-main-的差异与适用说明) · [macOS 首次打开](#macos-首次打开指引gatekeeper) · [开发与打包](#开发测试与打包) · [自动发布](#下载与自动发布cd)

本分支维护中南林业科技大学平安打卡的独立 **Electron + React 双平台桌面客户端**（支持 **Windows x64** 与 **macOS Apple Silicon (arm64)**，源自社区贡献者 [@XHuang234](https://github.com/XHuang234) 提交的 PR [#7](https://github.com/HeWhenJay/csuft-pingan-daka/pull/7)），定位为社区衍生桌面分支。

> **其他分支与架构导航**
> - [`main`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/main)：轻量跨平台本地 Web 控制台（**推荐优先使用**：零 Python 依赖、单域名精准抓包、支持 macOS `launchd` / Windows 任务计划程序系统级托管；**Intel Mac 请使用 `main` 分支 Web 控制台**）
> - [`android`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/android)：React + Capacitor Android 手机客户端
> - [`ios`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/ios)：React + Capacitor 8 iOS 客户端（实验性未签名 IPA，需自签侧载）

---

## 实机演示

![CSUFT 平安打卡 macOS 桌面端实机演示](./docs/demo-macos.gif)

- **高清录像**：[docs/demo-macos.mp4](./docs/demo-macos.mp4)（1320×946，20.8s，518 KB）
- **实录流程**：
  1. **首页看板与批量选中**：夜景北京时间钟与 4 账号脱敏列表，一键「全选」；
  2. **防风控执行与状态回显**：点击「立即打卡」触发批量防风控处理，实时展示执行状态与账号进度；
  3. **多账号抓包入口**：切换「OpenId」页展示多账号有效状态管理与单域名抓包入口；
  4. **历史与风控配置**：切换「历史」与「设置」页，展示周视图打卡明细、随机请求延迟、GPS 微偏移及托盘常驻配置。
- **隐私脱敏说明**：演示使用 4 个真实账号脱敏实录，全程严格脱敏：姓名仅保留姓氏（如 `何**`），学号仅保留前四位数字（如 `2024****`），OpenID 全程掩码处理。

> [!TIP]
> **录制工具说明 — [Better Quiet Computer Use](https://github.com/HeWhenJay/better-quiet-computer-use)**
>
> 上述实机视频全程由 [HeWhenJay/better-quiet-computer-use](https://github.com/HeWhenJay/better-quiet-computer-use) 自动操作并录制，基于极速语义/无障碍双通道 `batch` 宏操作、离屏虚拟显示器与原生穿透 AI 光标轨迹渲染，全程零焦点抢占（`AI Focus Stolen: 0`）与零鼠标劫持（`Mouse Hijack: 0 px`）。

---

## 本分支相比 `main` 的差异与适用说明

- **双平台图形客户端体验**：提供 Windows x64 与 macOS Apple Silicon (arm64) 原生桌面窗口、菜单栏/系统托盘常驻（依赖应用常驻运行触发 `node-cron` 定时任务，退出托盘后不触发）。
- **OpenID 抓包机制**：采用外置 `mitmproxy`（`mitmdump` / `mitmweb`）代理捕获，已限制仅监听 `127.0.0.1` 且通过 `--allow-hosts` 约束仅拦截 `simp.csuft.edu.cn` 与 `mitm.it`；支持 Windows 注册表与 macOS `networksetup` 系统代理快照备份与自动还原。
- **已同步主干逻辑修复**：
  - 学校 API 请求显式设置 `proxy: false`，避免受抓包或本地代理干扰；
  - 支持请假状态（`signStatus === 2` / `leaveFlag`）识别并视为正常跳过；
  - 按服务端返回的任务时间窗动态校验签到与补签时段。

---

## macOS 首次打开指引（Gatekeeper）

macOS 安装包使用 ad-hoc 本地签名（无付费 Apple Developer 证书）。首次打开若系统提示「已损坏，无法打开」或「无法验证开发者」，请任选以下一种方式处理：

1. 打开「**系统设置 → 隐私与安全性**」，在底部点击「**仍要打开**」；
2. 或在终端执行以下命令清除隔离属性后打开：
   ```bash
   xattr -cr /Applications/CSUFT-Safe-Checkin.app
   ```

> **提示**：macOS 客户端仅构建 `arm64`（Apple Silicon M 系列芯片）；Intel Mac 用户请使用 [`main`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/main) 分支的 Web 控制台。

---

## 开发、测试与打包

需要 Node.js >= 20（推荐 22 LTS）：

```bash
npm ci
npm run typecheck   # TypeScript 类型检查
npm test            # UI 契约测试 + 核心逻辑单元测试
npm run build       # 构建 main / preload / renderer 产物
```

### Windows x64 打包

需在 Windows 下准备 `tools/mitmproxy/bin/` 运行时与 `.NET Framework` `csc.exe`：

```bash
npm run dist
```

### macOS Apple Silicon (arm64) 打包

需在 macOS 下将官方 `mitmproxy.app` 解压至 `tools/mitmproxy/mitmproxy.app`：

```bash
npm run dist:mac
```

---

## 下载与自动发布（CD）

- 推送 `desktop-v*` Tag（如 `desktop-v2.1.0`）或在 `main` 分支运行 `Client Branches CD Dispatch`（`target=desktop-electron`）时，GitHub Actions 会并行在 `windows-latest` 与 `macos-latest` 上完成 `typecheck`、`test`、`build`，拉取并 SHA-256 校验官方 `mitmproxy` 后分别打包。
- 统一产出 `CSUFT-Safe-Checkin-Complete-Package.7z`、`CSUFT-Safe-Checkin-<version>-mac-arm64.dmg`、`CSUFT-Safe-Checkin-<version>-mac-arm64.zip` 与 `SHA256SUMS.txt` 并发布至同一个 GitHub Release（显式设置 `--latest=false`，不抢占 `main` 主线的 Latest Release）。

---

## 许可与致谢

- 原始 Electron 客户端由 [@XHuang234](https://github.com/XHuang234) 贡献（[#7](https://github.com/HeWhenJay/csuft-pingan-daka/pull/7)），由 [@HeWhenJay](https://github.com/HeWhenJay) 完成代理恢复、双平台适配、请假/时间窗等核心修复与 CI/CD 集成。
- 本项目仅供个人学习与研究交流使用，请遵守适用法律法规及学校相关规定，基于 [MIT License](./LICENSE) 开源。
