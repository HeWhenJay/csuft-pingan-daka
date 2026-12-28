<div align="center">

# 中南林业科技大学 · 平安打卡控制台 (v2.0.0)

**本地运行 · 无需 Python · 仅解密目标域名 · 支持系统原生定时任务的 CSUFT 平安打卡 / 平安签到 / 晚打卡工具**

[![Release](https://img.shields.io/github/v/release/HeWhenJay/csuft-pingan-daka?style=flat-square&color=0f766e)](https://github.com/HeWhenJay/csuft-pingan-daka/releases/latest)
[![Node](https://img.shields.io/badge/Node.js-%E2%89%A520.19%20%7C%2022%20LTS-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-2563eb?style=flat-square)](#快速开始)
[![Tests](https://img.shields.io/badge/Tests-22%20passed-147a4a?style=flat-square)](#测试)
[![License](https://img.shields.io/badge/License-MIT-63717b?style=flat-square)](./LICENSE)

[实机演示](#实机演示) · [快速开始](#快速开始) · [获取 OpenID](#获取-openid) · [主要功能](#主要功能) · [隐私与代理说明](#隐私与代理说明) · [常见问题](#常见问题) · [贡献者](#贡献者)

</div>

**常用检索词：** 中南林业科技大学 平安打卡、中南林业科技大学 平安签到、中南林业科技大学 晚打卡、中南林业科技大学平安打卡、CSUFT 平安打卡。

> **项目来源：** 本项目最初 Fork 自 [186526/csuft-unsafe-dorm](https://github.com/186526/csuft-unsafe-dorm)，并在 [HeWhenJay/csuft-pingan-daka](https://github.com/HeWhenJay/csuft-pingan-daka) 中持续独立迭代，签名机制分析参考 [Feather-P/ahut-dorm-sign](https://github.com/Feather-P/ahut-dorm-sign/blob/master/docs/%E8%AF%B7%E6%B1%82%E7%AD%BE%E5%90%8D%E6%9C%BA%E5%88%B6%E5%88%86%E6%9E%90.md)。项目完整保留原始作者信息与 MIT 许可证。

---

## 实机演示

> **隐私脱敏说明**：以下双端实机演示均使用 4 个真实账号脱敏实录（网页端实况包含已签与请假账号识别及真实 90 天历史热力图），姓名仅保留姓氏（如 `何**`），学号仅保留前四位数字（如 `2024****`），OpenID 全程掩码处理。

### 网页端控制台（`main` 主线）

![CSUFT 平安打卡网页端控制台实机演示（双窗抓包捕获 OpenID 与多账号管理）](./docs/demo-console.gif)

- **高清录像**：[docs/demo-console.mp4](./docs/demo-console.mp4)（1360×720，20.7s，531 KB）
- **实录流程**：
  1. **4 账号只读探活**：AI 光标点击「全量探活」，实时显示请求延迟（ms）并自动识别正常/已签与请假状态；
  2. **热力图与开启单域名捕获**：滚轮浏览 90 天打卡热力图与最近自动记录，点击「开始本机捕获」启动仅监听 `simp.csuft.edu.cn` 的零依赖代理；
  3. **跨窗微信小窗登录**：AI 光标划出跨窗轨迹飞向右侧微信小程序，2 连击「点击登录」触发重新登录（小程序提示「登录自动失败，请重试！」同时已拦截到请求）；
  4. **秒级捕获并自动还原代理**：控制台捕获 `getOpenidByJsCode` 中的 OpenID 并自动脱敏展示，同时透明放行其他连接并自动恢复系统代理；
  5. **脱敏日志与系统托管**：点击展开今日自动打卡脱敏日志详情，并展示原生 `launchd` 系统级定时托管。
- **演示预览模式**：启动后访问 `http://127.0.0.1:3001/?demo=1` 可直接用模拟数据查看界面，不改动本地 `.env` 与日志。

### macOS 桌面端（`desktop-electron` 分支）

<details open>
<summary>展开/收起 macOS 桌面端实机演示动图（2.08 MB）</summary>

![CSUFT 平安打卡 macOS 桌面端实机演示](./docs/demo-macos.gif)

</details>

- **高清录像**：[docs/demo-macos.mp4](./docs/demo-macos.mp4)（1320×946，20.8s，518 KB）
- **实录流程**：
  1. **首页看板与批量选中**：夜景北京时间钟与 4 账号脱敏列表，一键「全选」；
  2. **防风控执行与状态回显**：点击「立即打卡」触发批量防风控处理，实时展示执行状态与账号进度；
  3. **多账号抓包入口**：切换「OpenId」页展示多账号有效状态管理与单域名抓包入口；
  4. **历史与风控配置**：切换「历史」与「设置」页，展示周视图打卡明细、随机请求延迟、GPS 微偏移及托盘常驻配置。
- **获取桌面端**：前往 [`desktop-electron`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/desktop-electron) 分支查看说明，或在 [GitHub Releases](https://github.com/HeWhenJay/csuft-pingan-daka/releases) 下载对应安装包。

> [!TIP]
> **录制工具说明 — [Better Quiet Computer Use](https://github.com/HeWhenJay/better-quiet-computer-use)**
>
> 上述双端实机视频**全程由作者的另一个开源项目 [HeWhenJay/better-quiet-computer-use](https://github.com/HeWhenJay/better-quiet-computer-use) 自动操作并录制**：基于新版极速语义/无障碍双通道 `batch` 宏操作、离屏虚拟显示器与原生穿透 AI 光标轨迹渲染，全程保持零焦点抢占（`AI Focus Stolen: 0`）与零鼠标劫持（`Mouse Hijack: 0 px`）。
>
> **Better Quiet Computer Use** 是一套面向 MCP 客户端（Claude Code、Cursor、Codex、Windsurf、Cline、Antigravity 等）的**跨平台（macOS & Windows 10/11）静默 Computer Use MCP 工具集**：
> - **不抢焦点、不抢鼠标**：支持双通道后台原生控件读写与批量宏操作、滚轮翻页、拖拽及离线 OCR（macOS Apple Vision / Windows WinRT OCR），执行期间不影响用户正常使用电脑；
> - **虚拟屏 / 离屏沙盒与画中画**：在独立虚拟显示器（macOS）或屏外沙盒（Windows）里运行有头浏览器和桌面应用，提供多窗口实时画中画和原生穿透 AI 光标；
> - **常用扩展能力**：支持免插件接管日常浏览器、按需 VM 隔离、跨平台操作 Gemini 网页版，以及统一 CLI 和 Python / TypeScript SDK。

---

## 隐私与代理说明

- **本地运行与存储**：Web 控制台和 API 仅监听本机 `127.0.0.1:3001`，OpenID、配置和签到日志都保存在本地目录，不向第三方发送数据。
- **只解密目标域名**：内置 Node.js 代理（不依赖 Python）只解密 `simp.csuft.edu.cn` 的请求。微信聊天、微信支付、浏览器访问等其它 HTTPS 流量均通过 TCP `CONNECT` 直接透传，不解密也不记录。如果抓包前本机已启用代理（HTTP / HTTPS / SOCKS5，例如 `127.0.0.1:10808`），抓包期间会自动转发给原有上级代理，并在控制台显示透传次数。
- **系统代理备份与恢复**：
  - 修改系统代理前，会先把原有网络代理配置（含 macOS `Wi-Fi` 的 HTTP / HTTPS / SOCKS5 状态）保存到 `.runtime/proxy-backup.json`；
  - 捕获结束、手动取消或进程收到退出信号（`SIGINT` / `SIGTERM` / `SIGHUP` / `exit`）时，自动按备份还原；
  - 如果遇到强杀进程或意外断电，下次启动会自动检查残留备份并恢复代理；
  - 控制台里也提供了「**紧急恢复系统代理**」和「**卸载本地根证书**」按钮，用完可以直接清理。

---

## 快速开始

### 方式 A：小白推荐 · 预构建包开箱即用（免 `npm install`）

只需电脑已安装 [Node.js 20.19+ 或 22 LTS](https://nodejs.org/)，无需配置开发环境或等待依赖编译：

1. 前往 [**GitHub Releases**](https://github.com/HeWhenJay/csuft-pingan-daka/releases/latest) 下载预构建压缩包：
   - **Windows / 通用**：`csuft-pingan-daka-v2.0.0-prebuilt.zip`
   - **macOS / Linux**：`csuft-pingan-daka-v2.0.0-prebuilt.tar.gz`
   - 同步提供 `SHA256SUMS.txt` 供完整性校验。
2. 解压至普通目录（如 `D:\csuft-pingan-daka` 或 `~/Projects/平安打卡`，macOS 请避免放在受隐私保护的 `Desktop` / `Documents` / `Downloads` 目录）：
   - **Windows**：直接双击 **`一键启动.bat`**
   - **macOS**：首次运行前在解压目录终端执行一次解除未签名隔离属性，随后双击 **`一键启动.command`**：
     ```bash
     xattr -dr com.apple.quarantine .
     ```
3. 脚本将自动启动本地服务并在默认浏览器打开 **`http://127.0.0.1:3001/`**。

### 方式 B：开发者源码运行

```bash
git clone https://github.com/HeWhenJay/csuft-pingan-daka.git
cd csuft-pingan-daka
npm install
```

- **开发模式（前后端热更新）**：
  ```bash
  npm run dev
  ```
- **生产构建与运行**：
  ```bash
  npm run build && npm run build:web && npm start
  ```

---

## 获取 OpenID

v2.0.0 不再需要安装 Python 或 `mitmproxy`，内置三种获取方式：

| 方式 | 适用场景 | 说明 | 权限 / 证书要求 |
| :--- | :--- | :--- | :--- |
| **方式 1：本机捕获（推荐）** | Windows / macOS 且已装桌面微信 | 自动识别当前网卡（Wi-Fi / 以太网），接管系统代理并透传原有上级代理，仅解密 `simp.csuft.edu.cn`，支持随时取消并还原代理 | 需临时信任本地根证书（可在控制台一键卸载） |
| **方式 2：iPhone / iPad 局域网扫码** | 无电脑微信、Linux 用户或习惯用手机 | 内置二维码与 `.mobileconfig` 下发，手机扫码安装证书并配置 Wi-Fi 代理即可捕获 | 需在 iOS 信任临时描述文件（用完即删） |
| **方式 3：文本 / HAR / cURL 提取** | 已有抓包工具或受限网络（全平台） | 拖入 `.har` 或粘贴 JSON / cURL / URL 文本自动解析 OpenID，兼容 Reqable / Stream / Proxyman / Charles / Fiddler | 无需系统权限或安装证书 |

### 常见注意事项

- **小程序缓存问题**：`getOpenidByJsCode` 只有在小程序重新登录时才会触发。开始捕获前，请在微信「最近使用」里**删掉「中南林业科技大学学生工作部」小程序再重新搜索打开**，进入「我的」点击登录。
- **iPhone / iPad 扫码**：
  - 扫码下载 `.mobileconfig` 时**必须用系统 Safari 打开**（微信内置浏览器会拦截安装）。
  - 安装描述文件后，还需要到 **设置 → 通用 → 关于本机 → 证书信任设置** 手动打开根证书的**完全信任开关**，否则会报 TLS 握手失败。
  - 如果校园网开启了 **AP 隔离** 导致手机连不上电脑局域网 IP，可以让手机开热点给电脑连，再扫码。
  - **Android 非 Root 设备**默认不信任用户 CA 证书，请直接用**方式 1（本机捕获）**或**方式 3（Reqable / 抓包粘贴提取）**。
- **备用方式**：如需切回旧方案，可在控制台「安全自愈与高级设置」中切换 `mitmproxy`，或在 `.env` 里设置 `ENABLE_WMPF_DEBUGGER_FALLBACK=1`（见 [WMPFDebugger 备用捕获说明](./docs/openid.md)）。

---

## 主要功能

### 1. 顶部状态栏
页面顶部实时展示四项运行状态：
- **定时调度**：当前生效的调度方式（macOS `launchd` / Windows 任务计划程序 / `node-cron`）；
- **下次打卡倒计时**：距离下一次自动签到的剩余时间；
- **账号状态**：汇总各账号校验结果，支持一键批量检测；
- **系统代理状态**：显示当前是否已恢复直连/原代理，异常时可直接点按钮恢复。

### 2. 多账号管理与只读校验
- 支持添加多个账号、自定义备注（如“主号”、“室友号”）和一键复制，OpenID 默认隐藏中间字符，可手动切换明文显示；
- 内置**只读校验**（`POST /api/accounts/verify`），只检查 OpenID 是否有效、今日是否已签及请假状态，**不会触发实际打卡**；
- 支持**请假状态自动识别并正常跳过**（批量手动打卡与系统定时打卡均自动跳过已签和请假账号）；
- `.env` 沿用 `openid=id1,id2` 格式，兼容旧版配置。

### 3. 90 天历史热力图与日志归档
- 扫描本地 `总日志/` 生成类似 GitHub Contributions 的 90 天签到热力图（**按当日终态精确着色**，统计成功天数、连续天数和总次数）；
- 点击任意日期格子或下方最近记录可直接展开对应日志；
- 签到日志按 `总日志/2026年日志/12月日志/第1周日志/年-月-日-时-分-秒+结果.log` 归档。

### 4. 系统原生定时任务（关闭窗口仍可运行）
- **macOS**：自动生成并加载用户级 `launchd` LaunchAgent（配置文件和日志放在 `automation/launchd/`）；
- **Windows**：自动注册 Windows 任务计划程序 `CSUFT-Pingan-Daka-Schedule`，支持错过补跑与失败重试；
- **自动跳过与补跑**：当天已经签到成功会自动跳过，失败时可在后续窗口补跑；注册系统任务后，**关闭浏览器和终端不会影响定时打卡**。
- **macOS 常驻网页服务（可选）**：
  ```bash
  npm run build && npm run build:web
  npm run service:install-web   # 注册 com.csuft.pingan-daka.web 常驻服务
  npm run launchd:check         # 检查 LaunchAgent 路径与加载状态
  ```

---

## 常用命令与本地端口

| 命令 | 用途 |
| :--- | :--- |
| `npm start` | 直接启动预编译后的生产版控制台与 API（`http://127.0.0.1:3001/`） |
| `npm run dev` | 同时启动后端 API（`3001`）与 Vite 前端热更新（`4173`） |
| `npm run build` / `npm run build:web` | 分别编译 TypeScript 后端（`out/`）与 React 前端（`web/dist/`） |
| `npm test` | 编译并运行全部 22 个单元测试 |
| `npm run package:release` | 构建跨平台预构建发布包（`.zip` / `.tar.gz` + `SHA256SUMS.txt`） |
| `npm run script` | 使用 `.env` 中的 OpenID 命令行手动签到 |
| `npm run script:schedule-runner` | 执行一次自动定时签到入口 |
| `npm run service:install-web` | 安装 macOS 常驻网页与 API 服务 |
| `npm run launchd:check` | 检查 macOS LaunchAgent 路径与配置 |

| 端口 | 绑定地址 | 用途 |
| :--- | :--- | :--- |
| `3001` | 仅 `127.0.0.1` | 后端 API 与本地 Web 控制台 |
| `4173` | 仅 `127.0.0.1` | Vite 开发服务器（仅 `npm run dev` 使用） |
| `8866` | 本机 `127.0.0.1` / 扫码 `0.0.0.0` | 抓包临时代理（捕获结束后立即关闭） |
| `62000` | 仅 `127.0.0.1` | WMPFDebugger WebSocket（仅启用备用方案时使用） |

---

## 测试

项目内置 **22 个基于 Node 原生 `node:test` 的单元测试**，覆盖以下模块：

- Node.js X.509 v3 根 CA 与 SAN 叶证书签发、复用、`openssl verify` 与真实 TLS 握手校验；
- Windows 命令输出 UTF-8 / GB18030 / GBK 解码，以及启动脚本换行规范（`.bat`/`.cmd` 为 CRLF，`.command` 为 LF）；
- 纯 TypeScript 二维码 SVG 编码；
- HAR / JSON / cURL / 纯文本 OpenID 提取与误报过滤；
- MITM 代理对非目标域名的 TCP 透传与 `AbortSignal` 取消机制；
- 90 天日志热力图聚合、日志读取与路径穿越防护；
- macOS `launchd` / Windows 任务计划程序脚本生成、执行锁防重入与上海时区计算。

```bash
npm test
```

---

## 常见问题

### 捕获启动后微信一直抓不到 OpenID？
1. 确认已在微信「最近使用」中**删掉平安打卡小程序**后再重新搜索打开，并进入「我的」点击登录；
2. 检查是否开了全局 VPN 或其它代理软件抢占系统代理（抓包时可先暂停）；
3. 如果本机微信受限，可以直接改用「**iPhone 扫码抓包**」或「**文本 / HAR 智能提取**」。

### 异常关闭导致电脑无法上网怎么办？
正常情况下，退出进程或重新启动本项目时会自动根据 `.runtime/proxy-backup.json` 恢复系统代理；也可以在控制台顶部状态栏或「安全自愈与高级设置」里点击「**紧急恢复系统代理**」，或者手动在系统网络设置中关闭 `127.0.0.1:8866` 代理。

### 相关文档
- [详细项目说明与使用指南](./docs/项目说明与使用指南.md)
- [命令行脚本与外部定时任务](./docs/running.md)
- [WMPFDebugger 备用捕获说明](./docs/openid.md)
- [macOS LaunchAgent 规范](./automation/launchd/README.md)

---

## 贡献者

感谢以下开发者对本项目的贡献与支持，欢迎通过 Issue 或 Pull Request 参与共建：

| 贡献者 | 角色 / 主要贡献 |
| :--- | :--- |
| [<img src="https://github.com/HeWhenJay.png?size=64" width="28" height="28" align="absmiddle" alt="HeWhenJay" /> **@HeWhenJay**](https://github.com/HeWhenJay) | 项目维护者；v2.0 控制台界面、零依赖单域名捕获与原生系统定时任务架构 |
| [<img src="https://github.com/186526.png?size=64" width="28" height="28" align="absmiddle" alt="186526" /> **@186526**](https://github.com/186526) | 上游原项目作者（[186526/csuft-unsafe-dorm](https://github.com/186526/csuft-unsafe-dorm)） |
| [<img src="https://github.com/AI343948.png?size=64" width="28" height="28" align="absmiddle" alt="AI343948" /> **@AI343948**](https://github.com/AI343948) | 贡献者；修复中文 Windows 下安装根证书弹窗被隐藏及 `certutil` 输出 GBK 乱码问题（[#5](https://github.com/HeWhenJay/csuft-pingan-daka/pull/5)），并定位报告 Windows `.bat`/`.cmd` 批处理 LF 换行解析错位问题 |
| [<img src="https://github.com/XHuang234.png?size=64" width="28" height="28" align="absmiddle" alt="XHuang234" /> **@XHuang234**](https://github.com/XHuang234) | 贡献者；贡献独立的 React/Capacitor Android 客户端（[`android`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/android) 分支）与 Windows Electron 桌面客户端（[`desktop-electron`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/desktop-electron) 分支），源自 [#7](https://github.com/HeWhenJay/csuft-pingan-daka/pull/7) |

---

## 客户端分支与生态（独立分支维护）

为保持 `main` 分支轻量、零 Python 依赖且开箱即用，社区贡献的独立客户端已在对应分支隔离维护：

| 分支 | 客户端形态 | 适用场景与定位 | Releases |
| :--- | :--- | :--- | :--- |
| **`main`**（当前） | **跨平台本地 Web 控制台** | **推荐优先使用**：零 Python 依赖、单域名精准 OpenID 抓包、90 天热力图与 macOS/Windows 系统级定时托管 | [Latest Release](https://github.com/HeWhenJay/csuft-pingan-daka/releases/latest) |
| [`android`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/android) | **React + Capacitor Android 客户端** | 手机端单账号/批量手动签到与状态检查（不含抓包与后台定时，可配合 `main` 抓包拿到 OpenID 后使用） | [`android-v*`](https://github.com/HeWhenJay/csuft-pingan-daka/releases) |
| [`desktop-electron`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/desktop-electron) | **Windows x64 + macOS Apple Silicon (arm64) 桌面端** | 社区衍生双平台桌面窗口客户端（托盘常驻 + 内置 mitmproxy 抓包） | [`desktop-v*`](https://github.com/HeWhenJay/csuft-pingan-daka/releases) |
| [`ios`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/ios) | **React + Capacitor 8 iOS 客户端（实验性）** | 实验性未签名 IPA（需 AltStore / SideStore / Sideloadly / TrollStore 或 Xcode 自签侧载，尚未经真机实测） | [`ios-v*`](https://github.com/HeWhenJay/csuft-pingan-daka/releases) |

> **Release 与 Tag 规范（CI/CD）**：
> - `v*`（如 `v2.0.0`）：由 `main` 分支触发 `Main Console CD`，自动发布跨平台预构建压缩包与 `SHA256SUMS.txt` 并更新 **Latest Release**；
> - `android-v*` / `desktop-v*`：由对应独立分支自动构建并发布独立 Release（显式设置 `--latest=false`，不覆盖主线 Latest）；
> - `ios-v*`：由 `ios` 分支自动构建实验性未签名 `.ipa` 并强制以 Pre-release（`--prerelease --latest=false`）发布；
> - 亦可在 GitHub Actions 中通过 `main` 分支的 `Client Branches CD Dispatch` 手动触发上述各分支的构建或补传产物。

---

## 使用与许可

本仓库仅供个人学习与研究交流使用，请遵守适用法律法规及学校相关规定，使用者需自行承担使用本项目的一切后果与责任。

项目基于 [MIT License](./LICENSE) 开源。
