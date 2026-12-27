# 平安打卡 Windows / Android 双端客户端

本目录提供独立的 Electron Windows 客户端和 React / Capacitor Android 客户端，以及两端共享的视觉组件，不替换仓库原有的 Web 控制台和后端。

## 下载与使用

在对应版本的 GitHub Releases 中提供以下现成安装包：

- Windows x64：`CSUFT-Safe-Checkin-Complete-Package.7z`。完整解压后运行根目录的 `CSUFT-Safe-Checkin.exe`，保留 `app` 和 `tools` 目录。该 Windows 程序未进行代码签名。
- Android：`pingan-checkin-Android.apk`（版本 1.8，versionCode 9）；另提供 APK 的 ZIP 备份。仅从可信发布来源安装，并自行核对 SHA-256。
- `SHA256SUMS.txt`：用于核对下载件的完整性，不代表安全审计或数字签名。

## 源码目录

| 目录 | 说明 |
| --- | --- |
| `desktop/` | Electron、React 桌面客户端（2.0.0） |
| `android/` | React、Capacitor Android 客户端 |
| `shared-ui/` | 双端共用的场景绘制代码 |

### 开发与构建

Windows：进入 `desktop/`，执行 `npm ci`、`npm run typecheck`、`npm run build`。完整便携版执行 `npm run pack` 前，需要按项目实际依赖准备官方 mitmproxy Windows 运行时及 7-Zip；不在 Git 源码中提交第三方二进制分发包。

Android：进入 `android/`，执行 `npm ci`、`npm run lint`、`npm test`。使用 Android SDK 和 JDK 按 [Android README](android/README.md) 配置本地开发环境后执行 `npm run android:build`。原发布版签名私钥及本地配置不提交；重新签名的 APK 无法直接覆盖使用不同签名的旧版本。

## 验证和隐私

本次提交前 Windows TypeScript 检查通过；Android lint 和全部 46 项单元测试通过。发布包来自现有已构建成品，未重新签名。未进行真实账号签到、抓包或真机安装验证。

不提交账号数据、签到日志、抓包记录、证书私钥、Android 签名备份、开发机配置、依赖缓存和构建输出。仅限个人学习研究，须遵守学校规定并获得账号所有者授权。请保留 [MIT 许可及原作者版权声明](LICENSE)。