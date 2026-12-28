# 平安打卡 · Android 客户端（`android` 分支）

本分支维护中南林业科技大学平安打卡的独立 **React + Capacitor Android 客户端**（源自社区贡献者 [@XHuang234](https://github.com/XHuang234) 提交的 PR [#7](https://github.com/HeWhenJay/csuft-pingan-daka/pull/7)），与仓库 [`main`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/main)（本地 Web 控制台、零依赖 OpenID 抓包与系统级定时托管）保持分支隔离、能力互补。

> **其他分支导航**
> - [`main`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/main)：轻量跨平台本地 Web 控制台（推荐优先使用，含单域名 OpenID 抓包与系统级定时任务）
> - [`desktop-electron`](https://github.com/HeWhenJay/csuft-pingan-daka/tree/desktop-electron)：Windows Electron 便携桌面客户端（社区衍生分支）

---

## 功能定位与能力边界

- **已支持**：
  - 单账号 / 多账号批量连通性检查（不提交签到）；
  - 单账号 / 多账号顺序一键签到与补签（按服务端任务时段自动判定）；
  - 自动识别「已签到」与「请假」状态（请假视为正常状态跳过，不再误报失败）；
  - 全程本机 `localStorage` 存储，OpenID / 姓名 / 学号默认脱敏显示，Android 禁用自动云备份（`allowBackup="false"`）。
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
npm run dev        # 浏览器本地调试 http://localhost:5173
```

---

## 跨平台构建 Android APK（macOS / Linux / Windows）

需要 **JDK 21** 与 **Android SDK**（可通过环境变量 `ANDROID_HOME` 指定，或复制 `android/local.properties.example` 为 `android/local.properties` 并填写 `sdk.dir`）：

```bash
npm run android:doctor   # 检查 JDK / Android SDK / adb 环境
npm run android:build    # 构建 Debug APK -> android/app/build/outputs/apk/debug/app-debug.apk
npm run android:release  # 构建 Release APK（需自行配置 android/keystore.properties）
```

> **中国大陆网络说明**：若下载 Gradle 分发包较慢，可临时将 `android/gradle/wrapper/gradle-wrapper.properties` 中的 `distributionUrl` 替换为国内镜像（仓库默认保留官方源与校验以保证 CI 与供应链安全）；Maven 依赖已在 `android/build.gradle` 中配置了官方源 + 阿里云回退镜像。

### 真机安装

- **ADB 安装（需开启 USB 调试）**：`adb install -r android/app/build/outputs/apk/debug/app-debug.apk`（Windows 也可运行 `npm run android:install`）。
- **手动安装**：将生成的 APK 拷贝至手机（如「下载」目录）后通过文件管理器安装；不同签名构建的 APK 无法覆盖安装旧签名版本，需先卸载旧版。
- **验证提示**：每次发正式 Release 前请在真实 Android 设备上实测一次登录与状态检查，确认学校接口与 `CapacitorHttp` 链路正常。

### 自动构建与 Release（CD）

- 推送 `android-v*` Tag（如 `android-v1.8.0`）或在 `main` 分支运行 `Client Branches CD Dispatch`（`target=android`）时，GitHub Actions 将自动执行 `lint`、`typecheck`、`test`、`cap:sync` 并构建 APK 发布到 GitHub Releases（显式设置 `--latest=false`，不抢占 `main` 主线的 Latest Release）。
- **签名机制**：若仓库配置了 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD` 4 个 Secrets，将自动产出正式签名版 `pingan-checkin-Android-<tag>.apk`；若未配置 Secrets，则自动降级为可直接安装的调试签名版 `pingan-checkin-Android-<tag>-debug.apk` 并标记为 Pre-release（附 `SHA256SUMS.txt` 与 `.zip` 备份）。

---

## 许可与致谢

- 原始 Android 客户端由 [@XHuang234](https://github.com/XHuang234) 贡献（[#7](https://github.com/HeWhenJay/csuft-pingan-daka/pull/7)），由 [@HeWhenJay](https://github.com/HeWhenJay) 完成分支解耦、请假与动态时间窗适配、跨平台构建及 CI 集成。
- 本项目仅供个人学习与研究交流使用，请遵守适用法律法规及学校相关规定，基于 [MIT License](./LICENSE) 开源。
