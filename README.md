# 平安打卡 · iOS 客户端（`ios` 分支 · 实验性）

本分支维护中南林业科技大学平安打卡的 **实验性 React + Capacitor 8 iOS 客户端**，基于独立的 `ios` 分支与仓库其他分支保持隔离、能力互补。

> **重要定位说明**
> - 本分支产出的 `.ipa` 为 **实验性未签名 IPA（Unsigned IPA）**，**尚未在 iOS 真机上实测**。
> - 安装需通过 **AltStore / SideStore / Sideloadly / TrollStore** 侧载，或使用 **Xcode** 导入自签名证书后安装到真机。
> - 所有 iOS CD Release 均强制标记为 **Pre-release（`--prerelease --latest=false`）**，不会抢占 `main` 主线的 Latest Release。

> **其他分支导航**
> - [`main`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/main)：轻量跨平台本地 Web 控制台（推荐优先使用，含单域名 OpenID 抓包与系统级定时任务）
> - [`android`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/android)：React + Capacitor Android 客户端
> - [`desktop-electron`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/desktop-electron)：Windows Electron 便携桌面客户端（社区衍生分支）

---

## 功能定位与能力边界

- **已支持**：
  - 单账号 / 多账号批量连通性检查（不提交签到）；
  - 单账号 / 多账号顺序一键签到与补签（按服务端任务时段自动判定）；
  - 自动识别「已签到」与「请假」状态（请假视为正常状态跳过，不再误报失败）；
  - 全程本机 `localStorage` 存储，OpenID / 姓名 / 学号默认脱敏显示；
  - 适配 iOS 刘海屏 / 灵动岛与底部 Home Indicator 安全区（`viewport-fit=cover` + `contentInset: 'never'` + CSS `env(safe-area-inset-*)`）。
- **暂不支持（请配合 `main` 分支使用）**：
  - **不包含手机端直接抓包获取 OpenID**：请先使用 [`main`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/main) 分支的「本机捕获」或「局域网扫码抓包」拿到 OpenID 后粘贴到本 App；
  - **不包含手机后台定时自动打卡**：如需全自动无人值守定时打卡，请使用 `main` 分支的 macOS `launchd` / Windows 任务计划程序托管。

---

## 本地开发与测试

需要 Node.js >= 20（推荐 22 LTS）：

```bash
npm ci
npm run lint       # oxlint 静态检查
npm run typecheck  # TypeScript 类型检查
npm test           # Vitest 单元测试
npm run build      # TypeScript + Vite 生产构建
npm run dev        # 浏览器本地调试 http://localhost:5173
```

---

## 构建 iOS 未签名 `.ipa`（macOS + Xcode）

Capacitor 8 iOS 工程采用 **Swift Package Manager（SPM）**（`ios/App/CapApp-SPM/Package.swift`），无需安装 CocoaPods。

在安装了完整 **Xcode** 的 macOS 上可执行：

```bash
npm ci
npm run cap:sync

xcodebuild \
  -project ios/App/App.xcodeproj \
  -scheme App \
  -configuration Release \
  -sdk iphoneos \
  -destination 'generic/platform=iOS' \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  ARCHS=arm64 \
  -derivedDataPath build/DerivedData \
  build

mkdir -p build/ipa/Payload
cp -R build/DerivedData/Build/Products/Release-iphoneos/App.app build/ipa/Payload/App.app
(cd build/ipa && zip -qry ../pingan-checkin-iOS-unsigned.ipa Payload)
```

### 侧载安装说明（未签名 IPA）

- **AltStore / SideStore / Sideloadly**：将 `pingan-checkin-iOS-*-unsigned.ipa` 导入工具，使用个人 Apple ID 重签名后安装到 iPhone / iPad（免费 Apple ID 需每 7 天续签一次）。
- **TrollStore（支持环境）**：可直接永久免签安装未签名 `.ipa`。
- **Xcode 自签**：在 macOS 上用 Xcode 打开 `ios/App/App.xcodeproj`，在 `Signing & Capabilities` 中选择你的 Team 并连接真机运行。

---

## 自动构建与 Release（CI/CD）

- **CI（`.github/workflows/ios-ci.yml`）**：监听 `ios` 分支的 `push` 与 `pull_request`：
  - `web-check`（`ubuntu-latest`）：执行 `lint`、`typecheck`、`test`、`build`；
  - `ios-ipa`（`macos-15`）：执行 `cap:sync` 与无签名 `xcodebuild`，打包并校验 `pingan-checkin-iOS-unsigned.ipa` 后上传为 Workflow Artifact。
- **CD（`.github/workflows/ios-cd.yml`）**：监听 `ios-v*` Tag（如 `ios-v1.8.0`）或手动 `workflow_dispatch`：
  - 在 `macos-15` 执行全套前端检查、无签名 `xcodebuild` 与 `.ipa` 打包校验，生成 `SHA256SUMS.txt`；
  - 独立 `publish` Job（仅授予 `contents: write`）以 `--prerelease --latest=false` 发布到 GitHub Releases。

---

## 许可与致谢

- 基于 MIT License（[LICENSE](./LICENSE)）开源，仅供个人学习与研究交流使用，请遵守适用法律法规及学校相关规定。
