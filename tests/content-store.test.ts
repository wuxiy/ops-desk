import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { handbookContent } from '../content/pod.ts'
import { canonicalize } from '../core/content-update.ts'
import { ContentStore } from '../core/content-store.ts'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')

function packageBytes(revision: number, text = '已更新的离线手册内容') {
  const handbook = JSON.parse(JSON.stringify(handbookContent))
  handbook.topics[0].body[0] = text
  const unsigned = {
    schema: 'opsdesk.content/v1', packageId: `pod-triage-update-${revision}`,
    revision, minAppVersion: '0.0.0', maxAppVersion: '0.0.0',
    issuedAt: '2026-12-20T00:00:00.000Z', handbooks: [handbook],
  }
  const value = { ...unsigned, signature: {
    algorithm: 'ed25519', keyId: 'test',
    value: sign(null, Buffer.from(canonicalize(unsigned)), privateKey).toString('base64'),
  } }
  return Buffer.from(JSON.stringify(value))
}

function makeStore(rootDir: string) {
  return new ContentStore(rootDir, handbookContent, {
    appVersion: '0.0.0', trustedKeys: { test: publicKey.export({ type: 'spki', format: 'pem' }).toString() },
  })
}

test('导入后原子激活并保留上一可信版本，显式回退可恢复旧内容', async () => {
  const root = await mkdtemp(join(tmpdir(), 'opsdesk-content-'))
  try {
    const store = makeStore(root)
    assert.equal((await store.load()).source, 'builtin')
    const first = await store.importPackage(packageBytes(1, '第一版内容'))
    assert.equal(first.ok, true)
    if (!first.ok) return
    assert.equal(first.snapshot.revision, 1)
    assert.equal(first.snapshot.canRollback, false)

    const second = await store.importPackage(packageBytes(2, '第二版内容'))
    assert.equal(second.ok, true)
    if (!second.ok) return
    assert.equal(second.snapshot.revision, 2)
    assert.equal(second.snapshot.canRollback, true)

    const rolledBack = await store.rollback()
    assert.equal(rolledBack.ok, true)
    if (!rolledBack.ok) return
    assert.equal(rolledBack.snapshot.revision, 1)
    assert.equal(rolledBack.snapshot.source, 'rollback')
    assert.equal(rolledBack.snapshot.handbook.topics[0]!.body[0], '第一版内容')
    assert.equal((await makeStore(root).load()).revision, 1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('拒绝更新时保持在用快照，损坏的 active 文件回退到上一可信版本', async () => {
  const root = await mkdtemp(join(tmpdir(), 'opsdesk-content-'))
  try {
    const store = makeStore(root)
    await store.load()
    await store.importPackage(packageBytes(1, '第一版内容'))
    await store.importPackage(packageBytes(2, '第二版内容'))
    const invalid = await store.importPackage(packageBytes(2, '重复修订'))
    assert.equal(invalid.ok, false)
    assert.equal((await store.current()).revision, 2)

    await writeFile(join(root, 'active.json'), '{破坏的 JSON')
    const recovered = await makeStore(root).load()
    assert.equal(recovered.revision, 1)
    assert.equal(recovered.source, 'rollback')
    assert.equal(recovered.handbook.topics[0]!.body[0], '第一版内容')
    assert.equal((await readFile(join(root, 'previous.json'))).length > 0, true)
    const importedAfterRecovery = await makeStore(root).importPackage(packageBytes(3, '第三版内容'))
    assert.equal(importedAfterRecovery.ok, true)
    if (!importedAfterRecovery.ok) return
    assert.equal(importedAfterRecovery.snapshot.canRollback, true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
