import { packager } from '@electron/packager'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createReadStream, existsSync, rmSync } from 'node:fs'
import { copyFile, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require = createRequire(import.meta.url)
const { name, version, productName, license } = require('../package.json')
const electronVersion = require('electron/package.json').version
const checksums = require('electron/checksums.json')
const filename = `electron-v${electronVersion}-darwin-arm64.zip`
const cached = resolve('release/runtime', filename)
const electronZipDir = existsSync(cached) ? resolve('release/runtime') : undefined
if (electronZipDir) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(cached)) hash.update(chunk)
  if (hash.digest('hex') !== checksums[filename]) throw Error('macOS 运行时摘要不匹配')
}

// Bundle only the generated desktop entry points, UI and licenses.
const manifest = { name, version, productName, license, main: 'main.cjs' }
await writeFile('dist/package.json', JSON.stringify(manifest, null, 2))
await copyFile('LICENSE', 'dist/LICENSE')
const notices = await Promise.all(['react', 'react-dom', 'scheduler', 'lucide-react'].map(async dep =>
  dep + '\n' + await readFile(`node_modules/${dep}/LICENSE`, 'utf8')
))
await writeFile('dist/THIRD-PARTY-NOTICES.txt', notices.join('\n\n'))
const [app] = await packager({
  dir: 'dist', name: productName, out: 'release', platform: 'darwin', arch: 'arm64',
  asar: true, prune: false, overwrite: true, electronVersion,
  electronZipDir, download: { checksums }, appBundleId: 'local.opsdesk',
  appCategoryType: 'public.app-category.developer-tools',
  // 本机开发版使用 ad-hoc 签名，未做 Developer ID 签名或公证。ad-hoc 没有团队标识，
  // 需要放开库校验，才能加载同样为 ad-hoc 的 Electron Framework。
  osxSign: {
    identity: '-', identityValidation: false,
    optionsForFile: () => ({
      entitlements: [
        'com.apple.security.cs.allow-jit',
        'com.apple.security.cs.allow-unsigned-executable-memory',
        'com.apple.security.cs.disable-library-validation',
      ],
    }),
  },
})
const zip = `release/OpsDesk-${version}-darwin-arm64.zip`
rmSync(zip, { force: true })
execFileSync('ditto', ['-c', '-k', '--keepParent', app, zip], { stdio: 'inherit' })
const digest = createHash('sha256')
for await (const chunk of createReadStream(zip)) digest.update(chunk)
const checksum = digest.digest('hex')
await writeFile(zip + '.sha256', `${checksum}  ${zip.slice('release/'.length)}\n`)
console.log(app, zip, checksum)
