# LaunchAgent 管理目录

这个目录保存本项目所有 macOS LaunchAgent 的**标准源文件**。`~/Library/LaunchAgents/` 只放 launchd 必须读取的安装副本，不作为人工编辑入口。

## 目录结构

```text
automation/launchd/
├── README.md
├── manifest.json
├── jobs/                 # 当前项目的标准 plist，每个任务一个文件
│   ├── com.csuft.pingan-daka.schedule.plist
│   └── com.csuft.pingan-daka.web.plist
├── logs/                 # 每个任务独立的标准输出和错误日志
│   ├── com.csuft.pingan-daka.schedule.out.log
│   └── com.csuft.pingan-daka.schedule.err.log
├── archive/              # 已停用但需要保留备查的 plist
└── templates/
    └── basic.plist       # 新任务模板
```

## 命名规范

1. 所有任务统一使用反向域名前缀：`com.csuft.pingan-daka.`
2. 后缀描述用途，只使用小写字母、数字和连字符，例如：
   - `com.csuft.pingan-daka.schedule`
   - `com.csuft.pingan-daka.bark-notify`
   - `com.csuft.pingan-daka.health-check`
3. 文件名必须与 plist 中的 `Label` 完全一致，并添加 `.plist` 扩展名。
4. 一个任务对应一个日志目录前缀；输出和错误分开记录。

## 安装位置

macOS 要求 LaunchAgent 从 `~/Library/LaunchAgents/` 加载，并且不会递归扫描子目录。因此系统目录中只放：

```text
~/Library/LaunchAgents/com.csuft.pingan-daka.<用途>.plist
```

标准文件、日志、备份和模板都留在本目录。不要直接修改系统目录中的安装副本；应修改 `jobs/` 中的标准文件，然后通过应用或任务管理工具重新安装。项目目录应放在 `~/Projects/平安打卡` 等普通位置，避免 `Desktop`、`Documents`、`Downloads` 的 macOS 隐私保护导致 LaunchAgent 无法读取。

## 新增任务流程

1. 复制 `templates/basic.plist`。
2. 按命名规范重命名，并把模板中的 `/absolute/path/to/project` 替换为当前项目的绝对路径。
3. 将输出和错误日志指向 `automation/launchd/logs/`。
4. 使用 `plutil -lint` 校验。
5. 安装到 `~/Library/LaunchAgents/` 并执行 `launchctl bootstrap gui/$(id -u) <plist>`。
6. 使用 `launchctl print gui/$(id -u)/<label>` 验证。
7. 更新 `manifest.json`。

`StandardOutPath` 和 `StandardErrorPath` 统一设为 `/dev/null`，避免 launchd 持有可插拔卷上的文件句柄。入口脚本通过 `CSUFT_LAUNCHD_LABEL` 和 `CSUFT_LAUNCHD_LOG_DIR` 把启动状态与异常写入本目录的 `logs/`。项目移动后必须重新生成 plist，不能只改系统目录中的安装副本。

## 常用检查

```bash
node scripts/check-launchd-layout.mjs
plutil -lint automation/launchd/jobs/*.plist
launchctl print gui/$(id -u)/com.csuft.pingan-daka.schedule
launchctl list | grep com.csuft.pingan-daka
```

也可以使用 npm 命令：

```bash
npm run launchd:check
```

该检查会验证命名空间、文件名与 Label、日志路径、`manifest.json` 登记情况、安装副本是否已加载，以及 plist 中的可执行文件、工作目录和运行目录是否仍指向当前项目。项目移动后如果这里报“仍指向”，请重新安装网页服务并在控制台保存定时任务。

## 当前任务

- `com.csuft.pingan-daka.web`：网页与 API 常驻服务，使用 `RunAtLoad` 和 `KeepAlive`，异常退出后自动恢复。
- `com.csuft.pingan-daka.schedule`：每日自动打卡定时任务，使用 `StartCalendarInterval`。

停用任务时先执行 `launchctl bootout gui/$(id -u)/<label>`，再删除系统目录中的安装副本。标准文件和日志需要保留时，移动到 `archive/` 或继续留在 `jobs/`。
