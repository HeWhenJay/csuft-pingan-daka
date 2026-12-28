import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(__dirname, '..')
const androidDir = join(projectRoot, 'android')
const mode = process.argv[2] === 'release' ? 'release' : 'debug'
const isWin = process.platform === 'win32'

function detectJavaHome() {
  if (process.env.JAVA_HOME && existsSync(join(process.env.JAVA_HOME, 'bin', isWin ? 'java.exe' : 'java'))) {
    return process.env.JAVA_HOME
  }

  const candidates = isWin
    ? [
        'C:\\Program Files\\Android\\Android Studio\\jbr',
        'C:\\Program Files\\Eclipse Adoptium\\jdk-21',
      ]
    : process.platform === 'darwin'
      ? [
          '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
          '/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home',
        ]
      : [
          '/opt/android-studio/jbr',
          '/usr/lib/jvm/java-21-openjdk-amd64',
          '/usr/lib/jvm/temurin-21-jdk-amd64',
        ]

  for (const dir of candidates) {
    if (existsSync(join(dir, 'bin', isWin ? 'java.exe' : 'java'))) {
      return dir
    }
  }
  return ''
}

function runOrExit(command, args, env, cwd = projectRoot) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    stdio: 'inherit',
    shell: isWin && command.endsWith('.cmd'),
  })
  if (result.error) {
    console.error(`[ERROR] Failed to execute ${command}: ${result.error.message}`)
    process.exit(1)
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

const env = { ...process.env }
const detectedJavaHome = detectJavaHome()
if (detectedJavaHome) {
  env.JAVA_HOME = detectedJavaHome
  env.PATH = `${join(detectedJavaHome, 'bin')}${isWin ? ';' : ':'}${env.PATH ?? ''}`
  console.log(`[JDK] JAVA_HOME = ${detectedJavaHome}`)
}

const npmCmd = isWin ? 'npm.cmd' : 'npm'
console.log('[CAP] Running npm run cap:sync...')
runOrExit(npmCmd, ['run', 'cap:sync'], env, projectRoot)

const gradleCmd = isWin ? join(androidDir, 'gradlew.bat') : join(androidDir, 'gradlew')
const task = mode === 'release' ? 'assembleRelease' : 'assembleDebug'
console.log(`[GRADLE] Running ${task}...`)
runOrExit(gradleCmd, ['-p', androidDir, task], env, projectRoot)

const candidates =
  mode === 'release'
    ? [
        join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'),
        join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release-unsigned.apk'),
      ]
    : [join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')]

const apkPath = candidates.find((p) => existsSync(p))
if (!apkPath) {
  console.error(`[ERROR] Expected APK not found in: ${candidates.join(', ')}`)
  process.exit(1)
}

console.log(`[APK] BUILD SUCCESS: ${apkPath}`)
if (apkPath.endsWith('app-release-unsigned.apk')) {
  console.log('[NOTE] android/keystore.properties 未配置，已产出未签名 Release APK。')
}
