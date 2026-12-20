import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { handbookContent } from '../content/pod.ts'
import { MAX_PACKAGE_BYTES, canonicalize, verifyContentPackage } from '../core/content-update.ts'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const appVersion = '0.0.0'

function packageBytes(overrides: Record<string, unknown> = {}) {
  const unsigned = {
    schema: 'opsdesk.content/v1',
    packageId: 'pod-triage-update',
    revision: 1,
    minAppVersion: appVersion,
    maxAppVersion: appVersion,
    issuedAt: '2026-12-20T00:00:00.000Z',
    handbooks: [JSON.parse(JSON.stringify(handbookContent))],
    ...overrides,
  }
  const payload = canonicalize(unsigned)
  const signature = sign(null, Buffer.from(payload), privateKey).toString('base64')
  return Buffer.from(JSON.stringify({ ...unsigned, signature: {
    algorithm: 'ed25519', keyId: 'test', value: signature,
  } }))
}

const options = {
  appVersion,
  currentRevision: 0,
  builtIn: handbookContent,
  trustedKeys: { test: publicKey.export({ type: 'spki', format: 'pem' }).toString() },
}

test('接受签名、兼容版本和已审核动作不变的离线内容包', () => {
  const result = verifyContentPackage(packageBytes(), options)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.package.revision, 1)
  assert.equal(result.handbook.id, handbookContent.id)
  assert.equal(result.digest.length, 64)
})

test('拒绝篡改签名、重复版本、越界版本和未信任密钥', () => {
  const valid = packageBytes()
  const parsed = JSON.parse(valid.toString())
  parsed.revision = 2
  assert.equal(verifyContentPackage(JSON.stringify(parsed), options).ok, false)
  assert.equal(verifyContentPackage(packageBytes({ revision: 0 }), options).ok, false)
  assert.equal(verifyContentPackage(packageBytes({ minAppVersion: '1.0.0' }), options).ok, false)
  assert.equal(verifyContentPackage(packageBytes({ signature: { algorithm: 'ed25519', keyId: 'unknown', value: 'AA==' } }), options).ok, false)
})

test('拒绝外链、HTML、动作命令或参数变更', () => {
  const external = JSON.parse(JSON.stringify(handbookContent))
  external.topics[0].body[0] = '查看 https://example.invalid/secret'
  assert.equal(verifyContentPackage(packageBytes({ handbooks: [external] }), options).ok, false)

  const changedAction = JSON.parse(JSON.stringify(handbookContent))
  changedAction.actions[0].command = 'kubectl get pods'
  assert.equal(verifyContentPackage(packageBytes({ handbooks: [changedAction] }), options).ok, false)
})

test('拒绝超限和分支断链，避免新旧索引混用', () => {
  const broken = JSON.parse(JSON.stringify(handbookContent))
  broken.branches[1].options[0].followUp = 'missing-branch'
  assert.equal(verifyContentPackage(packageBytes({ handbooks: [broken] }), options).ok, false)

  const oversized = JSON.parse(JSON.stringify(handbookContent))
  oversized.topics[0].body[0] = 'x'.repeat(9000)
  assert.equal(verifyContentPackage(packageBytes({ handbooks: [oversized] }), options).ok, false)
  assert.equal(verifyContentPackage(new Uint8Array(MAX_PACKAGE_BYTES + 1), options).ok, false)
})
