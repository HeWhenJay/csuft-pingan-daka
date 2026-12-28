# 平安打卡 · Windows Electron 客户端（`desktop-electron` 分支）

本分支维护中南林业科技大学平安打卡的独立 **Electron + React Windows 桌面客户端**（源自社区贡献者 [@XHuang234](https://github.com/XHuang234) 提交的 PR [#7](https://github.com/HeWhenJay/csuft-pingan-daka/pull/7)），定位为社区衍生桌面分支。

> **其他分支导航**
> - [`main`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/main)：轻量跨平台本地 Web 控制台（**推荐优先使用**：零 Python 依赖、单域名精准抓包、支持 macOS `launchd` / Windows 任务计划程序系统级托管）
> - [`android`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/android)：React + Capacitor Android 手机客户端

---

## 本分支相比 `main` 的差异与适用说明

- **图形客户端体验**：提供独立 Electron 桌面窗口与系统托盘常驻（依赖应用常驻运行触发 `node-cron` 定时任务，关闭托盘后不触发）。
- **OpenID 抓包机制**：采用外置 `mitmproxy`（`mitmdump` / `mitmweb`）代理捕获，已限制仅监听 `127.0.0.1` 且通过 `--allow-hosts` 约束仅拦截 `simp.csuft.edu.cn` 与 `mitm.it`，同时修复了 Windows 系统代理恢复正则，停止抓包后可正确还原用户原有代理配置。
- **已同步主干逻辑修复**：
  - 学校 API 请求显式设置 `proxy: false`，避免受抓包或本地代理干扰；
  - 支持请假状态（`signStatus === 2` / `leaveFlag`）识别并视为正常跳过；
  - 按服务端返回的任务时间窗动态校验签到与补签时段。

---

## 开发、测试与打包

需要 Node.js >= 20（推荐 22 LTS）：

```bash
npm ci
npm run typecheck   # TypeScript 类型检查
npm test            # UI 契约测试 + 核心逻辑单元测试
npm run build       # 构建 main / preload / renderer 产物
```

如需构建 Windows 便携压缩包（需在 Windows 下准备 `tools/mitmproxy/bin/` 运行时与 `.NET Framework` `csc.exe`）：

```bash
npm run dist
```

## 下载与自动发布（CD）

- 推送 `desktop-v*` Tag（如 `desktop-v2.0.0`）或在 `main` 分支运行 `Client Branches CD Dispatch`（`target=desktop-electron`）时，GitHub Actions（`windows-latest`）会自动完成 `typecheck`、`test`、`build`，拉取并 SHA-256 校验官方 `mitmproxy` 便携版后执行 `npm run pack`。
- 产出 `CSUFT-Safe-Checkin-Complete-Package.7z` 与 `SHA256SUMS.txt` 并发布至 GitHub Releases（显式设置 `--latest=false`，不抢占 `main` 主线的 Latest Release）。

---

## 许可与致谢

- 原始 Electron 客户端由 [@XHuang234](https://github.com/XHuang234) 贡献（[#7](https://github.com/HeWhenJay/csuft-pingan-daka/pull/7)），由 [@HeWhenJay](https://github.com/HeWhenJay) 完成代理恢复与请假/时间窗等核心修复、分支隔离与 CI 集成。
- 本项目仅供个人学习与研究交流使用，请遵守适用法律法规及学校相关规定，基于 [MIT License](./LICENSE) 开源。
