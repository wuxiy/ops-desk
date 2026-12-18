import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { branches, search } from '../content/pod.ts'
import { checkCommand, statusCommand, validContext, validPod, validNamespace, isTarget } from '../core/commands.ts'
import { TriageSession } from '../core/session.ts'

const target = { context: 'lab-a', namespace: 'demo', pod: 'worker-7' }
const expected = 'kubectl --context=lab-a --namespace=demo get pod worker-7 -o custom-columns=PHASE:.status.phase,REASON:.status.reason'
function prepare() {
  let now = 0
  const flow = new TriageSession(randomUUID, () => now)
  const ticket = flow.confirmTarget(target.context, target.context)!
  const preview = flow.preview(ticket, target)!
  const writes: string[] = []
  const host = { confirm: async () => true, write: async (text: string) => { writes.push(text) } }
  return { flow, host, ticket, preview, writes, expire: () => { now += 120_000 } }
}

test('场景检索覆盖中英文、大小写、组合查询和空结果', () => {
  for (const term of ['Pod', '驱逐', 'EVICTED', '镜像', 'imagepullbackoff', 'K8s manifest unknown', 'CronJob']) {
    assert.ok(search(term).length > 0)
  }
  assert.equal(search('未收录的内容').length, 0)
  assert.equal(search('  ').length, 4)
})

test('两条固定命令与手册逐字一致，D 更换两个字段', () => {
  const doc = readFileSync('docs/examples/pod-triage.md', 'utf8')
  assert.deepEqual(doc.match(/^kubectl .+$/gm), [checkCommand, expected])
  assert.equal(statusCommand(target), expected)
  assert.equal(statusCommand({ ...target, namespace: 'demo-b', pod: 'worker-8' }),
    expected.replace('=demo ', '=demo-b ').replace('worker-7', 'worker-8'))
})

test('严格按名称边界校验，拒绝空白、换行、拼接、额外字段和错误类型', () => {
  assert.ok(validContext('1-A_b.c') && validContext('a'.repeat(64)))
  assert.ok(validNamespace('a') && validNamespace('a'.repeat(63)))
  assert.ok(validPod('0.a-b.1') && validPod(('a'.repeat(63) + '.').repeat(3) + 'a'.repeat(61)))
  assert.ok(!validPod(('a'.repeat(63) + '.').repeat(3) + 'a'.repeat(62)))
  for (const v of [null, '', [], 12, {}, true, ' demo', 'demo ', 'demo\n', 'demo\r', 'a\0b', 'a\u202eb', '--help', 'a | b', 'a;b', 'a'.repeat(65)]) {
    assert.ok(!validContext(v) && !validNamespace(v) && !validPod(v))
  }
  for (const v of ['.a', 'a.', 'a..b', 'a.-b', 'a-.b', 'ABC', 'a_b', 'a-', 'a'.repeat(64)]) assert.ok(!validPod(v))
  for (const v of ['a.', '1', 'K', 'a_b', 'a-', 'a'.repeat(64)]) assert.ok(!validNamespace(v))
  for (const v of [{ ...target, command: 'other' }, { ...target, pod: 1 }, { ...target, namespace: '' }, null, [], {}]) {
    assert.equal(isTarget(v), false)
  }
})

test('A 未核对和目标不一致均不能生成查询，旧会话失效', () => {
  const { flow, ticket } = prepare()
  assert.equal(flow.preview(ticket, { ...target, context: 'lab-b' }), null)
  assert.equal(flow.confirmTarget('lab-a', 'lab-b'), null)
  assert.equal(flow.preview(ticket, target), null)
  assert.equal(flow.confirmTarget('', ''), null)
  assert.equal(flow.begin().text, checkCommand)
  assert.equal(flow.preview('', target), null)
})

test('只接受主进程的单次 ID，原样写入，无换行', async () => {
  const { flow, host, preview, writes } = prepare()
  assert.equal(await flow.copy(expected, host), 'stale')
  preview.text = '别的内容'
  assert.equal(await flow.copy(preview.id, host), 'copied')
  assert.equal(await flow.copy(preview.id, host), 'stale')
  const check = flow.begin()
  assert.equal(await flow.copy(check.id, host), 'copied')
  assert.deepEqual(writes, [expected, checkCommand])
})

test('目标修改、无效输入、失效、切会话和超时均拒绝旧 ID', async () => {
  for (const action of ['edit', 'invalid', 'choice', 'change', 'expire']) {
    const { flow, ticket, host, preview, expire, writes } = prepare()
    if (action === 'edit') flow.preview(ticket, { ...target, pod: 'worker-8' })
    if (action === 'invalid') flow.preview(ticket, { ...target, command: 'extra' })
    if (action === 'choice') flow.invalidate()
    if (action === 'change') flow.confirmTarget('lab-b', 'lab-b')
    if (action === 'expire') expire()
    assert.equal(await flow.copy(preview.id, host), 'stale')
    assert.deepEqual(writes, [])
  }
})

test('取消和写入失败消耗预览，不能重试旧 ID', async () => {
  const { flow, ticket, host, preview, writes } = prepare()
  assert.equal(await flow.copy(preview.id, { ...host, confirm: async () => false }), 'cancelled')
  assert.equal(await flow.copy(preview.id, host), 'stale')
  const next = flow.preview(ticket, target)!
  assert.equal(await flow.copy(next.id, { ...host, write() { throw Error() } }), 'error')
  assert.equal(await flow.copy(next.id, host), 'stale')
  assert.deepEqual(writes, [])
})

test('等待系统剪贴板写入完成，异步拒绝不能误报成功或复用预览', async () => {
  const { flow, host, preview, writes } = prepare()
  const write = async () => {
    await Promise.resolve()
    throw new Error('clipboard unavailable')
  }
  assert.equal(await flow.copy(preview.id, { ...host, write }), 'error')
  assert.equal(await flow.copy(preview.id, host), 'stale')
  assert.deepEqual(writes, [])
})

test('原生确认过程中拒绝并发与过期写入，保留新的预览', async () => {
  const { flow, ticket, host, preview, writes } = prepare()
  let next = ''
  const result = await flow.copy(preview.id, { ...host, confirm: async () => {
    assert.equal(await flow.copy(preview.id, host), 'stale')
    next = flow.preview(ticket, { ...target, pod: 'worker-8' })!.id
    return true
  } })
  assert.equal(result, 'stale')
  assert.deepEqual(writes, [])
  assert.equal(await flow.copy(next, host), 'copied')
  assert.deepEqual(writes, [expected.replace('worker-7', 'worker-8')])
})

test('每条判读路径提供事实、缺失证据与下一步，不把复制当作已执行', () => {
  assert.equal(branches.length, 4)
  const options = branches.flatMap(branch => branch.options)
  assert.equal(options.length, 15)
  for (const { result } of options) {
    assert.ok(result.fact && result.missing && result.next)
    assert.doesNotMatch(result.fact, /已执行|已修复|已恢复/)
  }
  assert.match(options.find(o => o.label === '未执行')!.result.fact, /未执行/)
})
