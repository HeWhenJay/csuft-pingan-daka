import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const projectRoot = join(__dirname, '..')
const isWin = process.platform === 'win32'
const adbBinary = isWin ? 'adb.exe' : 'adb'

function check(label, ok, detail) {
  const icon = ok ? '  PASS' : '  FAIL'
  console.log(`${icon}  ${label}${detail ? ` (${detail})` : ''}`)
}

console.log(`Android SDK 环境诊断 (${process.platform})\n`)

const envHome = process.env.ANDROID_HOME
const envRoot = process.env.ANDROID_SDK_ROOT
check('ANDROID_HOME', !!envHome, envHome || '未设置')
check('ANDROID_SDK_ROOT', !!envRoot, envRoot || '未设置')
check('JAVA_HOME', !!process.env.JAVA_HOME, process.env.JAVA_HOME || '未设置（将尝试 PATH 或 Android Studio JBR）')

const propsPath = join(projectRoot, 'android', 'local.properties')
let propsDir = null
if (existsSync(propsPath)) {
  const raw = readFileSync(propsPath, 'utf-8')
  const m = raw.match(/^sdk\.dir\s*=\s*(.+)$/m)
  propsDir = m ? m[1].trim().replace(/\\:/g, ':').replace(/\\\\/g, '\\') : null
  check('android/local.properties', !!propsDir, propsDir || 'sdk.dir 未设置')
} else {
  check('android/local.properties', false, '文件不存在（若已配置 ANDROID_HOME 可省略）')
}

const sdkDir = envHome || envRoot || propsDir
if (sdkDir) {
  const platformTools = join(sdkDir, 'platform-tools', adbBinary)
  check('adb 工具', existsSync(platformTools), platformTools)
  const buildToolsDir = join(sdkDir, 'build-tools')
  check('build-tools 目录', existsSync(buildToolsDir), buildToolsDir)
} else {
  console.log('\n常见 Android SDK 路径检测:')
  const user = homedir()
  const candidates = isWin
    ? [
        join(user, 'AppData', 'Local', 'Android', 'Sdk'),
        'C:\\Android\\Sdk',
        join(user, 'Android', 'Sdk'),
      ]
    : process.platform === 'darwin'
      ? [
          join(user, 'Library', 'Android', 'sdk'),
          join(user, 'Android', 'Sdk'),
        ]
      : [
          join(user, 'Android', 'Sdk'),
          '/usr/local/lib/android/sdk',
        ]
  let found = false
  for (const p of candidates) {
    if (existsSync(join(p, 'platform-tools', adbBinary))) {
      console.log(`  FOUND: ${p}`)
      found = true
    }
  }
  if (!found) {
    console.log('  未找到 Android SDK')
    console.log('\n如需构建 APK，请:')
    console.log('  1. 安装 Android Studio 或 Android Commandline Tools: https://developer.android.com/studio')
    console.log('  2. 设置 ANDROID_HOME，或复制 android/local.properties.example 为 android/local.properties 并设置 sdk.dir=')
  }
}
