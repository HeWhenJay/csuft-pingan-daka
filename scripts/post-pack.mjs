import { cpSync, rmSync, existsSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, dirname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const rootDir = join(__dirname, '..')
const releaseDir = join(rootDir, 'release')
const builderDebugFile = join(releaseDir, 'builder-debug.yml')

const appName = 'CSUFT-Safe-Checkin'
const archiveName = `${appName}-Complete-Package.7z`

const unpackedDir = join(releaseDir, 'win-unpacked')
if (!existsSync(unpackedDir)) {
  console.error('Error: win-unpacked not found. Run electron-builder first.')
  process.exit(1)
}

const finalDir = join(releaseDir, appName)
const appDir = join(finalDir, 'app')

rmSync(finalDir, { recursive: true, force: true })

cpSync(unpackedDir, appDir, { recursive: true })
cpSync(join(rootDir, 'tools'), join(finalDir, 'tools'), { recursive: true })

const wmpfDir = join(finalDir, 'tools', 'wmpf-debugger')
if (existsSync(wmpfDir)) {
  rmSync(wmpfDir, { recursive: true, force: true })
}

// Clean residual runtime/cache files from tools/
function cleanToolsResiduals(dir, cleaned = []) {
  if (!existsSync(dir)) return cleaned
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === '__pycache__') {
        rmSync(fullPath, { recursive: true, force: true })
        cleaned.push(fullPath)
      } else {
        cleanToolsResiduals(fullPath, cleaned)
      }
    } else if (
      entry.name === 'captured-openids.jsonl' ||
      entry.name === '.DS_Store' ||
      entry.name.endsWith('.pyc') ||
      entry.name.endsWith('.log')
    ) {
      rmSync(fullPath, { force: true })
      cleaned.push(fullPath)
    }
  }
  return cleaned
}
const cleanedResiduals = cleanToolsResiduals(join(finalDir, 'tools'))
console.log(`Cleaned ${cleanedResiduals.length} residual tool entries${cleanedResiduals.length ? `: ${cleanedResiduals.join(', ')}` : '.'}`)

// Verify bundled mitmproxy binaries
const mitmBinDir = join(finalDir, 'tools', 'mitmproxy', 'bin')
const requireMitmproxy = process.env.CSUFT_REQUIRE_MITMPROXY === '1'
for (const exeName of ['mitmdump.exe', 'mitmweb.exe']) {
  const exePath = join(mitmBinDir, exeName)
  if (!existsSync(exePath)) {
    const msg = `Missing mitmproxy binary: ${exePath}`
    if (requireMitmproxy) {
      console.error(`Error: ${msg}`)
      process.exit(1)
    }
    console.warn(`Warning: ${msg}`)
    continue
  }
  const size = statSync(exePath).size
  if (size < 1024 * 1024) {
    const msg = `mitmproxy binary ${exePath} is unexpectedly small (${size} bytes)`
    if (requireMitmproxy) {
      console.error(`Error: ${msg}`)
      process.exit(1)
    }
    console.warn(`Warning: ${msg}`)
  }
}

const launcherSrc = join(__dirname, 'launcher.exe')
const launcherDst = join(finalDir, `${appName}.exe`)
cpSync(launcherSrc, launcherDst)

writeFileSync(join(finalDir, 'Instructions.txt'), [
  'CSUFT Safe Checkin - 使用说明',
  '============================',
  '',
  '这是便携目录版，无需安装。解压完整包后，双击根目录的 CSUFT-Safe-Checkin.exe 即可运行。',
  '',
  '重要说明：',
  '1. 不要只复制 exe 文件。',
  '2. 不要删除 app 文件夹。',
  '3. 不要删除 tools 文件夹。',
  '4. app 是程序运行文件，普通用户不用打开。',
  '5. tools 是抓包工具环境，普通用户不用打开。',
  '6. 如果提示缺少文件，请重新完整解压 CSUFT-Safe-Checkin-Complete-Package.7z。',
  '',
  '文件夹说明：',
  '- CSUFT-Safe-Checkin.exe：根目录启动器，用户只需要双击它。',
  '- app/：真正的 Electron 程序运行目录，请勿删除。',
  '- tools/：OpenId 抓包工具环境，请勿删除。',
  '- Instructions.txt：使用说明。',
  '',
  '首次使用：',
  '1. 完整解压 CSUFT-Safe-Checkin-Complete-Package.7z。',
  '2. 打开解压后的 CSUFT-Safe-Checkin 文件夹。',
  '3. 双击根目录的 CSUFT-Safe-Checkin.exe。',
  '4. 进入 OpenId 页面。',
  '5. 如果已有 OpenId，可以手动输入并保存。',
  '6. 如果没有 OpenId，可以使用自动抓取。',
  '',
  'OpenId 抓取：',
  '1. 点击开始抓取。',
  '2. 软件会启动本地抓包代理（仅监听 127.0.0.1，且已限制仅拦截 simp.csuft.edu.cn 与 mitm.it，不解密其他 HTTPS 流量），并打开证书安装页面。',
  '3. 按页面提示下载并安装 Windows 证书。',
  '4. 打开微信。',
  '5. 进入中南林业科技大学学生工作部小程序。',
  '6. 在小程序内退出登录。',
  '7. 重新登录小程序。',
  '8. 软件捕获 OpenId 后会自动验证并保存。',
  '9. 抓取完成后，点击停止抓取（软件已内置系统代理备份与还原修复，停止抓包或退出后会自动恢复原代理设置）。',
  '',
  '后台常驻说明：',
  '1. 关闭窗口后，程序会保留在系统托盘中。',
  '2. 后台常驻时仍会执行定时打卡。',
  '3. 如需重新打开窗口，请双击托盘图标，或再次双击根目录的 CSUFT-Safe-Checkin.exe。',
  '4. 如需彻底退出，请在托盘菜单中点击退出。',
  '',
  '常见问题：',
  '1. 打不开程序：',
  '   请先完整解压压缩包，不要在压缩包内直接运行。',
  '',
  '2. 提示缺少文件：',
  '   请重新完整解压 CSUFT-Safe-Checkin-Complete-Package.7z，不要删除 app 或 tools 文件夹。',
  '',
  '3. 抓不到 OpenId：',
  '   请确认已经安装证书，并在微信小程序内退出登录后重新登录。',
  '',
  '4. 抓包提示缺少工具：',
  '   请确认 tools/mitmproxy/bin/mitmdump.exe、tools/mitmproxy/bin/mitmweb.exe、tools/mitm/openid-capture-addon.py 都存在。',
  '',
  '免责声明：',
  '本工具仅供学习交流使用，请勿用于违法违规行为，请勿用于扰乱学校规章制度。使用者需自行承担使用后果与责任。',
].join('\n'), 'utf-8')

console.log('Post-pack complete!')
console.log(`  App dir: ${appDir}`)
console.log(`  Launcher: ${launcherDst}`)
console.log(`  Tools: ${join(finalDir, 'tools')}`)

rmSync(unpackedDir, { recursive: true, force: true })
console.log('  Cleaned win-unpacked')

rmSync(builderDebugFile, { force: true })

const archivePath = join(releaseDir, archiveName)
const bundledSevenZip = join(rootDir, 'node_modules', '7zip-bin', 'win', 'x64', '7za_orig.exe')
const whereResult = spawnSync('where.exe', ['7z'], { encoding: 'utf8' })
const systemSevenZip = whereResult.status === 0
  ? whereResult.stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean)
  : ''
const sevenZip = systemSevenZip || (existsSync(bundledSevenZip) ? bundledSevenZip : '7z')

rmSync(archivePath, { force: true })
const archiveResult = spawnSync(
  sevenZip,
  ['a', '-t7z', '-mx=9', archivePath, basename(finalDir)],
  {
    cwd: releaseDir,
    stdio: 'inherit',
  },
)

if (archiveResult.error || archiveResult.status !== 0) {
  console.error('Error: failed to create complete package archive.')
  if (archiveResult.error) console.error(archiveResult.error.message)
  process.exit(1)
}

console.log(`  Archive: ${archivePath}`)

const allowedReleaseEntries = new Set([basename(finalDir), basename(archivePath)])
for (const entry of readdirSync(releaseDir, { withFileTypes: true })) {
  if (!allowedReleaseEntries.has(entry.name)) {
    rmSync(join(releaseDir, entry.name), { recursive: true, force: true })
  }
}
