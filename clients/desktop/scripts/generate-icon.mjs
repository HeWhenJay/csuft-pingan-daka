import sharp from 'sharp'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const rootDir = join(__dirname, '..')

const svgPath = join(rootDir, 'resources', 'icon.svg')
const svgBuffer = readFileSync(svgPath)

const sizes = [16, 32, 48, 64, 128, 256]

function createIco(pngMap) {
  const entries = []
  let offset = 6 + 16 * sizes.length

  for (const size of sizes) {
    const data = pngMap.get(size)
    const h = size >= 256 ? 0 : size
    entries.push({ w: h, h, data, offset })
    offset += data.length
  }

  const header = Buffer.alloc(6 + 16 * sizes.length)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    const base = 6 + i * 16
    header.writeUInt8(e.w, base)
    header.writeUInt8(e.h, base + 1)
    header.writeUInt8(0, base + 2)
    header.writeUInt8(0, base + 3)
    header.writeUInt16LE(1, base + 4)
    header.writeUInt16LE(32, base + 6)
    header.writeUInt32LE(e.data.length, base + 8)
    header.writeUInt32LE(e.offset, base + 12)
  }

  return Buffer.concat([header, ...entries.map((e) => e.data)])
}

async function main() {
  const buildDir = join(rootDir, 'build')
  const resourcesDir = join(rootDir, 'resources')
  if (!existsSync(buildDir)) mkdirSync(buildDir, { recursive: true })

  const pngMap = new Map()
  for (const size of sizes) {
    const png = await sharp(svgBuffer).resize(size, size).png().toBuffer()
    pngMap.set(size, png)
    const pngPath = join(resourcesDir, `icon-${size}.png`)
    writeFileSync(pngPath, png)
    console.log(`Generated ${pngPath} (${png.length} bytes)`)
  }

  writeFileSync(join(resourcesDir, 'icon.png'), pngMap.get(256))

  const ico = createIco(pngMap)
  writeFileSync(join(buildDir, 'icon.ico'), ico)
  writeFileSync(join(resourcesDir, 'icon.ico'), ico)
  console.log(`Generated icon.ico (${ico.length} bytes)`)
  console.log('Done!')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
