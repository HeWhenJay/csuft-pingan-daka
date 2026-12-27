import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const projectRoot = join(__dirname, '..')

function check(label, ok, detail) {
  const icon = ok ? '  PASS' : '  FAIL'
  console.log(`${icon}  ${label}${detail ? ` (${detail})` : ''}`)
}

console.log('Android SDK 环境诊断\n')

// 1. Environment variables
const envHome = process.env.ANDROID_HOME
const envRoot = process.env.ANDROID_SDK_ROOT
check('ANDROID_HOME', !!envHome, envHome || '未设置')
check('ANDROID_SDK_ROOT', !!envRoot, envRoot || '未设置')

// 2. local.properties
const propsPath = join(projectRoot, 'android', 'local.properties')
let propsDir = null
if (existsSync(propsPath)) {
  const raw = readFileSync(propsPath, 'utf-8')
  const m = raw.match(/^sdk\.dir\s*=\s*(.+)$/m)
  propsDir = m ? m[1].trim() : null
  check('android/local.properties', !!propsDir, propsDir || 'sdk.dir 未设置')
} else {
  check('android/local.properties', false, '文件不存在')
}

// 3. Common Windows SDK paths
const sdkDir = envHome || envRoot || propsDir
if (sdkDir) {
  const platformTools = join(sdkDir, 'platform-tools', 'adb.exe')
  check('adb 工具', existsSync(platformTools), platformTools)
  const buildToolsDir = join(sdkDir, 'build-tools')
  check('build-tools 目录', existsSync(buildToolsDir), buildToolsDir)
} else {
  console.log('\n常见 Windows SDK 路径检测:')
  const user = homedir()
  const candidates = [
    join(user, 'AppData', 'Local', 'Android', 'Sdk'),
    'C:\\Android\\Sdk',
    join(user, 'Android', 'Sdk'),
  ]
  let found = false
  for (const p of candidates) {
    if (existsSync(join(p, 'platform-tools', 'adb.exe'))) {
      console.log(`  FOUND: ${p}`)
      found = true
    }
  }
  if (!found) {
    console.log('  未找到 Android SDK')
    console.log('\n如需构建 APK，请:')
    console.log('  1. 安装 Android Studio: https://developer.android.com/studio')
    console.log('  2. 复制 android/local.properties.example 为 android/local.properties')
    console.log('  3. 在 local.properties 中设置 sdk.dir=')
  }
}
