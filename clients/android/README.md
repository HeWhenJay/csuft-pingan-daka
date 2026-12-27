# 平安打卡 (CSUFT 宿舍签到)

## Web 开发

```sh
npm install
npm run dev          # http://localhost:5173
```

## 连通性检查

浏览器打开后：

1. 输入 OpenId → 保存
2. 点击「连通性检查（不提交签到）」
3. 观察日志确认登录、任务列表、任务详情、签到状态全部通过

该操作不会提交签到，仅验证 API 连通性。

## Android APK 构建

### 1. 配置 Android SDK

```powershell
Copy-Item android\local.properties.example android\local.properties
```

编辑 `android/local.properties`，填入本地 Android SDK 路径：

```properties
sdk.dir=C\:\\Users\\YOUR_NAME\\AppData\\Local\\Android\\Sdk
```

### 2. 构建 debug APK

```powershell
npm run android:build
```

APK 产出路径：`android/app/build/outputs/apk/debug/app-debug.apk`

### 3. 环境诊断

```powershell
npm run android:doctor
```

## 真机安装

两条路线任选其一。

### 路线 A：ADB 自动安装（需 USB 调试）

前提：手机已开启开发者选项、USB 调试，且 `adb devices` 能看到授权设备。

```powershell
npm run android:install
```

### 路线 B：手动安装（不需 USB 调试）

适用场景：Windows 能看到手机但 ADB 检测不到设备（华为 HDC 模式常见情况）。

```powershell
npm run android:open-apk
```

然后手动复制 `app-debug.apk` 到手机（如 Download/下载 文件夹），在手机文件管理中点击安装。

华为手机常见提示及处理：

| 提示 | 操作 |
|------|------|
| 未知来源安装 | 点击「允许本次安装」 |
| 纯净模式 | 点击「继续安装」或「已知风险」 |
| 增强防护 | 点击「仍要安装」 |

> Windows 能看到手机不代表 ADB 能看到。如果 `adb devices` 为空，直接走路线 B。

## 隐私说明

- UI 日志、历史记录中的 OpenId、姓名、学号均脱敏显示
- 敏感信息仅存储在本地 localStorage，不上传
- 报告、截图等不得包含完整身份信息
