<div align="center">

# 中南林业科技大学 · 平安打卡控制台 (v2.0.0)

**本地运行 · 零 Python 依赖 · 单域名精准捕获 · 系统级原生定时托管的 CSUFT 平安打卡 / 平安签到 / 晚打卡工具**

[![Release](https://img.shields.io/github/v/release/HeWhenJay/csuft-pingan-daka?style=flat-square&color=0f766e)](https://github.com/HeWhenJay/csuft-pingan-daka/releases/latest)
[![Node](https://img.shields.io/badge/Node.js-%E2%89%A520.19%20%7C%2022%20LTS-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-2563eb?style=flat-square)](#快速开始)
[![Tests](https://img.shields.io/badge/Tests-19%20passed-147a4a?style=flat-square)](#工程质量与自动化测试)
[![License](https://img.shields.io/badge/License-MIT-63717b?style=flat-square)](./LICENSE)

[快速开始（免安装）](#快速开始) · [三合一 OpenID 获取](#三合一-openid-获取方案) · [控制台核心能力](#控制台核心能力) · [隐私与安全设计](#隐私与安全设计) · [常见问题](#常见问题) · [贡献者](#贡献者)

</div>

**常用检索词：** 中南林业科技大学 平安打卡、中南林业科技大学 平安签到、中南林业科技大学 晚打卡、中南林业科技大学平安打卡、CSUFT 平安打卡。

> **项目来源：** 本项目最初 Fork 自 [186526/csuft-unsafe-dorm](https://github.com/186526/csuft-unsafe-dorm)，并在 [HeWhenJay/csuft-pingan-daka](https://github.com/HeWhenJay/csuft-pingan-daka) 中持续独立迭代，签名机制分析参考 [Feather-P/ahut-dorm-sign](https://github.com/Feather-P/ahut-dorm-sign/blob/master/docs/%E8%AF%B7%E6%B1%82%E7%AD%BE%E5%90%8D%E6%9C%BA%E5%88%B6%E5%88%86%E6%9E%90.md)。项目完整保留原始作者信息与 MIT 许可证。

---

## 实机演示与界面预览

![CSUFT 平安打卡控制台 v2.0 实机演示（含微信小窗点击登录与完整抓包闭环）](./docs/demo-console.gif)

- 🎬 **高清无损实机直录**：点击查看 [docs/demo-console.mp4](./docs/demo-console.mp4)（一镜到底实录：点击「开始本机捕获」→ AI 光标跨窗 OCR 定位并点击桌面微信小程序「点击登录」→ 实机命中 `getOpenidByJsCode` 捕获 OpenID → 自动还原系统代理并完成只读校验，全程关键信息已严格打码脱敏）
- 🔒 **实机端到端抓包验证实测图**：已完成 macOS + 桌面微信实机端到端验证（`getOpenidByJsCode` 精准命中、非目标流量自动链式透传上级代理、退出立即还原 HTTP/HTTPS/SOCKS5 系统代理、只读探活通过），详见下方实测对比图（已严格打码脱敏）。
- 👀 **安全体验模式**：启动控制台后访问 `http://127.0.0.1:3001/?demo=1` 即可进入**脱敏演示预览模式**——该模式完全使用合成模拟数据，不读取本地 `.env` 与真实日志，方便新用户安全体验或录屏分享。

> [!TIP]
> **关于本演示视频的录制工具 — [Better Quiet Computer Use](https://github.com/HeWhenJay/better-quiet-computer-use)**
>
> 上方实机抓包演示视频**全程由作者自研的开源项目 [HeWhenJay/better-quiet-computer-use](https://github.com/HeWhenJay/better-quiet-computer-use) 完成操控与录制**（画面中可见的蓝色 AI 光标、跨窗轨迹拖尾、OCR 目标框选与操作状态胶囊均为该项目原生实时渲染，全程实现 `AI Focus Stolen: 0` 与 `Mouse Hijack: 0 px`）。
>
> **Better Quiet Computer Use** 是一套面向所有 MCP 宿主（Claude Code、Cursor、Codex、Windsurf、Cline、Antigravity 等）的**跨平台（macOS & Windows 10/11）零打扰静默 Computer Use MCP 套件**：
> - **零抢焦点 & 零物理鼠标劫持**：后台原生控件读写与点击、平滑滚轮翻页、按住拖拽及本地离线 OCR（macOS Apple Vision / Windows WinRT OCR），全程不打断用户当前前台工作；
> - **虚拟屏 / 离屏安全沙盒与多窗实况画中画**：在无共享边虚拟显示器（macOS）或屏外沙盒（Windows）静默运行有头浏览器与桌面应用，并配备 Codex 风格多窗口实时画中画与原生 AI 视觉光标；
> - **完整工具生态**：支持免扩展接管日常浏览器、按需 VM/沙盒强隔离、跨平台 Gemini 网页静默控制，以及统一 CLI 与零依赖 Python / TypeScript SDK。

<details>
<summary><strong>点击展开 5 张脱敏实测与界面截图（含实机微信捕获对比图 / 总览 / 热力图与日志抽屉 / iPhone 扫码 / 深色定时任务）</strong></summary>

| 控制台总览与脱敏账号卡 | 本机零依赖捕获与 90 天热力图（含日志抽屉） |
| :---: | :---: |
| ![控制台总览与脱敏账号卡](./docs/ui-overview.png) | ![本机零依赖捕获与 90 天热力图](./docs/ui-openid-capture.png) |
| **iPhone / iPad 局域网扫码抓包** | **深色模式与指定日期系统级定时任务** |
| ![iPhone / iPad 局域网扫码抓包](./docs/ui-lan-qr.png) | ![深色模式与指定日期系统级定时任务](./docs/ui-schedule.png) |

#### 实机端到端 OpenID 捕获验证（已严格打码脱敏）

![实机端到端 OpenID 捕获验证](./docs/ui-openid-capture-live.png)

</details>

---

## 隐私与安全设计

> [!IMPORTANT]
> **三项零妥协的本地安全底线**
>
> 1. **100% 纯本地运行**：主 Web 控制台与 API 仅监听本机回环地址 `127.0.0.1:3001`，所有账号凭据、OpenID 与签到记录均保存在本地目录，绝不向任何第三方服务器上报个人数据。
> 2. **纯 Node.js 单域名精准 MITM 代理（零 Python 依赖）**：内置抓包代理**仅对 `simp.csuft.edu.cn` 进行 TLS 解密**。微信聊天、微信支付、浏览器访问等所有其它 HTTPS 连接均走纯 TCP `CONNECT` 透明透传（不解密、不记录）；若抓包前本机已启用 HTTP / HTTPS / SOCKS5 上级代理（如 `127.0.0.1:10808`），会自动记录完整快照并在抓包期间**自动链式透明透传上级代理**，控制台实时显示透明放行次数。
> 3. **三道系统代理崩溃自愈保险**：
>    - **抓取前快照**：修改系统代理前自动备份原网络代理配置（含 macOS `Wi-Fi` HTTP / HTTPS / SOCKS5 状态）至 `.runtime/proxy-backup.json`；
>    - **退出同步还原**：监听 `SIGINT` / `SIGTERM` / `SIGHUP` / `exit` 信号，捕获完成、取消或异常退出时同步按快照完整还原系统代理；
>    - **启动自检修复**：即使遭遇极端断电或强杀进程，下次启动时会自动检测残留快照并自动修复网络代理。
>    - 控制台内同时内置一键「**紧急恢复系统代理**」与一键「**卸载本地根证书**」按钮，随时可彻底清理环境。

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

## 三合一 OpenID 获取方案

v2.0.0 彻底移除了对 Python / `mitmproxy` 虚拟环境的强依赖，内置三种互补的 OpenID 提取路径：

| 获取模式 | 适用人群与场景 | 原理与特点 | 权限 / 证书要求 |
| :--- | :--- | :--- | :--- |
| **模式 1：本机零依赖精准捕获（推荐）** | Windows / macOS 且已装桌面微信 | 自动识别活跃网卡（Wi-Fi / 以太网），接管系统代理并自动链式透传原有 HTTP/HTTPS/SOCKS5 上级代理，仅解密 `simp.csuft.edu.cn`，支持秒级取消与退出完整还原 | 需临时信任本地根证书（支持控制台一键卸载） |
| **模式 2：iPhone / iPad 局域网扫码抓包** | 无 PC 微信用户、Linux 用户、习惯手机操作 | 内置纯 TypeScript 二维码与 `.mobileconfig` 一键下发，手机扫码安装证书并配置 Wi-Fi 代理即可捕获 | 需 iOS 信任临时描述文件（用完即删） |
| **模式 3：文本 / HAR / cURL 智能提取** | 已有抓包工具或受限网络环境（全平台通用） | 拖拽 `.har` 或粘贴 JSON / cURL / URL 响应自动解析 OpenID，兼容 Reqable / Stream / Proxyman / Charles / Fiddler | **零系统权限、零证书安装** |

### 关键操作与避坑提示

- **全平台共性坑（小程序缓存）**：`getOpenidByJsCode` 仅在小程序重新登录时触发。开始捕获前，请在微信下拉「最近使用」**将“中南林业科技大学学生工作部”小程序删除后重新搜索打开**，进入「我的」点击重新登录。
- **模式 2（iPhone / iPad）**：
  - 扫码下载 `.mobileconfig` 时**必须使用系统自带 Safari 浏览器**（微信内置浏览器会拦截描述文件安装）。
  - 安装描述文件后，请务必前往 **设置 → 通用 → 关于本机 → 证书信任设置**，手动打开该根证书的**完全信任开关**（漏掉此步会报 TLS 握手失败）。
  - 若校园网开启了 **AP 隔离** 导致手机无法访问电脑局域网 IP，可改用手机开个人热点供电脑连接后再扫码。
  - **Android 非 Root 设备**因系统策略默认忽略用户级 CA 证书，请直接使用**模式 1（本机捕获）**或**模式 3（Reqable / 抓包粘贴提取）**。
- **高级备用方案**：如需使用传统方式，可在控制台「安全自愈与高级设置」中切换回 `mitmproxy`，或在 `.env` 中配置 `ENABLE_WMPF_DEBUGGER_FALLBACK=1`（详见 [WMPFDebugger 备用捕获说明](./docs/openid.md)）。

---

## 控制台核心能力

### 1. 顶部 4 胶囊系统遥测条
首屏实时汇聚运行关键指标：
- **调度引擎状态**：实时显示 macOS `launchd` / Windows 任务计划程序 / `node-cron` 托管状态；
- **下次自动打卡倒计时**：精确至秒的动态倒计时；
- **账号健康度（一键全量探活）**：汇总多账号校验结果，一键并发探活；
- **网络代理安全态**：实时监控代理是否处于干净直连态，异常或捕获中一键恢复。

### 2. 账号隐私保护与只读连通性测试
- OpenID 在卡片与日志中**默认脱敏遮罩**（如 `oDem••••••••cDe1`），支持一键显隐、一键复制与自定义备注标签（如“主号”、“室友号”）；
- 内置 **只读连通性测试**（`POST /api/accounts/verify`），验证 OpenID 是否有效并查看今日是否已签，**绝不触发实际打卡提交**；
- `.env` 保持 `openid=id1,id2` 格式 100% 向后兼容。

### 3. 90 天打卡历史热力图与分级日志归档
- 扫描本地 `总日志/` 生成类似 GitHub Contributions 的 90 天打卡热力图（成功天数、连续打卡天数、累计执行次数）；
- 点击任意日期格子或下方最近记录，可直接展开查看**已自动脱敏**的完整执行日志；
- 自动签到日志按 `总日志/2026年日志/12月日志/第1周日志/年-月-日-时-分-秒+结果.log` 自动归档。

### 4. 系统级原生定时任务（关掉窗口照常运行）
- **macOS**：自动生成并加载用户级 `launchd` LaunchAgent（标准源文件与日志统一归口在 `automation/launchd/`）；
- **Windows**：自动注册 Windows 任务计划程序 `CSUFT-Pingan-Daka-Schedule`，启用错过尽快补跑与失败自动重试；
- **智能去重与补跑**：当日已成功签到自动跳过，失败则支持后续补跑；系统任务安装成功后，**关闭浏览器控制台与终端窗口不会中断定时打卡**。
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
| `npm test` | 编译并运行全部 19 个自动化单元测试 |
| `npm run package:release` | 构建跨平台预构建发布包（`.zip` / `.tar.gz` + `SHA256SUMS.txt`） |
| `npm run script` | 使用 `.env` 中的 OpenID 命令行手动签到 |
| `npm run script:schedule-runner` | 执行一次自动定时签到入口 |
| `npm run service:install-web` | 安装 macOS 常驻网页与 API 服务 |
| `npm run launchd:check` | 巡检 macOS LaunchAgent 路径与配置规范 |

| 端口 | 绑定地址 | 用途 |
| :--- | :--- | :--- |
| `3001` | 仅 `127.0.0.1` | 后端 API 与本地 Web 控制台（绝不对外暴露） |
| `4173` | 仅 `127.0.0.1` | Vite 开发服务器（仅 `npm run dev` 使用） |
| `8866` | 本机 `127.0.0.1` / 扫码 `0.0.0.0` | 单域名精准捕获临时代理（捕获结束立即关闭） |
| `62000` | 仅 `127.0.0.1` | WMPFDebugger WebSocket（仅显式启用备用方案时使用） |

---

## 工程质量与自动化测试

项目内置 **19 个基于原生 `node:test` 的自动化单元测试**，覆盖核心安全与调度链路：

- 纯 Node.js X.509 v3 根 CA 与 SAN 叶证书签发、持久化复用、`openssl verify` 与真实 TLS 握手校验；
- Windows 本地命令输出 UTF-8 / GB18030 / GBK 自动解码校验与跨平台启动脚本换行规范（`.bat`/`.cmd` CRLF、`.command` LF）校验；
- 纯 TS 零依赖 QR Code SVG 编码校验；
- HAR / JSON / cURL / 纯文本 OpenID 提取与误报过滤；
- 单域名精准 MITM 代理对非目标域名的纯 TCP 透明透传与 `AbortSignal` 秒级取消测试；
- 90 天日志热力图聚合、OpenID 自动脱敏与路径穿越防护；
- macOS `launchd` / Windows 任务计划程序脚本生成、执行锁防重入与上海时区推导。

```bash
npm test
```

---

## 常见问题

### 捕获启动后微信一直抓不到 OpenID？
1. 确认已在微信「最近使用」中**删除平安打卡小程序**后再重新搜索打开，并进入「我的」点击重新登录；
2. 检查系统网络是否开了全局 VPN / 代理软件抢占系统代理（抓包期间可先暂停其它代理工具）；
3. 若本机微信受限，直接切换到「**iPhone 扫码抓包**」或「**文本 / HAR 智能提取**」。

### 异常关闭导致电脑无法上网怎么办？
正常情况下，退出进程或重新启动本项目时会自动通过 `.runtime/proxy-backup.json` 恢复系统代理；也可以在控制台顶部遥测条或「安全自愈与高级设置」中点击「**紧急恢复系统代理**」，或手动在系统网络设置中关闭 `127.0.0.1:8866` 代理。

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

---

## 使用与许可

本仓库仅供个人学习与研究交流使用，请遵守适用法律法规及学校相关规定，使用者需自行承担使用本项目的一切后果与责任。

项目基于 [MIT License](./LICENSE) 开源。
