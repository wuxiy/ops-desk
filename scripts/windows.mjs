import { packager } from '@electron/packager'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { copyFile, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require = createRequire(import.meta.url)
const { name, version, productName, license } = require('../package.json')
const electronVersion = require('electron/package.json').version
const checksums = require('electron/checksums.json')
const filename = `electron-v${electronVersion}-win32-x64.zip`
const cached = resolve('release/runtime', filename)
const electronZipDir = existsSync(cached) ? resolve('release/runtime') : undefined
if (electronZipDir) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(cached)) hash.update(chunk)
  if (hash.digest('hex') !== checksums[filename]) throw Error('Windows 运行时摘要不匹配')
}

// Bundle only the generated desktop entry points, UI and licenses.
const manifest = { name, version, productName, license, main: 'main.cjs' }
await writeFile('dist/package.json', JSON.stringify(manifest, null, 2))
await copyFile('LICENSE', 'dist/LICENSE')
const notices = await Promise.all(['react', 'react-dom', 'scheduler', 'lucide-react'].map(async dep =>
  dep + '\n' + await readFile(`node_modules/${dep}/LICENSE`, 'utf8')
))
await writeFile('dist/THIRD-PARTY-NOTICES.txt', notices.join('\n\n'))
const paths = await packager({
  dir: 'dist', name: productName, out: 'release', platform: 'win32', arch: 'x64',
  asar: true, prune: false, overwrite: true, electronVersion, electronZipDir,
  download: { checksums },
})
console.log(paths.join('\n'))
