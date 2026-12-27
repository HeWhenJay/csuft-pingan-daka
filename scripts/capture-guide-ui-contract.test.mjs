import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const captureGuidePath = fileURLToPath(new URL('../src/renderer/components/openid/CaptureGuide.tsx', import.meta.url))
const globalStylesPath = fileURLToPath(new URL('../src/renderer/styles/global.css', import.meta.url))

const captureGuide = await readFile(captureGuidePath, 'utf8')
const globalStyles = await readFile(globalStylesPath, 'utf8')

const requiredBehavior = [
  'api?.openId.captureStart()',
  'api?.openId.captureStop()',
  'api?.openId.capturePanel()',
  'api?.openId.openCertPage()',
  'api?.openId.onCaptureProgress',
  'api?.openId.validate(openId)',
  'api?.openId.save(savedId)',
  "window.open('http://mitm.it', '_blank')",
  "window.open('http://127.0.0.1:8889', '_blank')",
  'onCaptured()',
  'prev.slice(-50)',
  'extractedCandidates',
  '验证并保存',
  "case 'checking_env':",
  "case 'proxy_ready':",
  "case 'waiting_for_wechat':",
  "case 'waiting_for_login':",
  "case 'captured':",
  "case 'validated':",
  "case 'error':",
]

const requiredVisualHooks = [
  'capture-guide',
  'capture-status-deck',
  'capture-step-rail',
  'capture-action-dock',
  'capture-fallback',
  'capture-log-terminal',
]

for (const snippet of requiredBehavior) {
  assert.ok(captureGuide.includes(snippet), `CaptureGuide must preserve behavior: ${snippet}`)
}

for (const hook of requiredVisualHooks) {
  assert.ok(captureGuide.includes(hook), `CaptureGuide must render the visual hook: ${hook}`)
  assert.ok(globalStyles.includes(`.${hook}`), `global.css must define the visual hook: ${hook}`)
}

assert.equal((captureGuide.match(/title: '/g) ?? []).length, 5, 'CaptureGuide must preserve five guided steps')
const extractionSection = captureGuide.slice(captureGuide.indexOf('const patterns = ['), captureGuide.indexOf('const found:'))
assert.equal((extractionSection.match(/\{20,64\}/g) ?? []).length, 4, 'CaptureGuide must preserve four extraction patterns')

console.log('CaptureGuide UI behavior and visual contract: PASS')
