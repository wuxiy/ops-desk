import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildHandoffText } from '../core/handoff.ts'

const target = { context: 'lab-a', namespace: 'demo-b', pod: 'worker-8' }

test('交接摘要只包含允许字段和人工判读，不宣称执行或修复', () => {
  const text = buildHandoffText({
    handbookId: 'pod-triage', handbookVersion: 'pod-triage/1',
    branchId: 'image-pull', optionId: 'manifest-unknown', target,
    recordedAt: Date.parse('2026-12-20T00:00:00+08:00'),
  })
  assert.ok(text)
  assert.match(text, /OpsDesk 交接摘要/)
  assert.match(text, /手册：Pod 异常排查（pod-triage\/1）/)
  assert.match(text, /目标：lab-a \/ demo-b \/ worker-8/)
  assert.match(text, /判读：ImagePullBackOff · manifest unknown/)
  assert.match(text, /人工观察：镜像拉取事件显示 manifest unknown。/)
  assert.match(text, /待核实：实际引用与发布记录中的镜像标识是否一致。/)
  assert.match(text, /下一步：对照发布记录核对镜像仓库、名称、标签或摘要。/)
  assert.doesNotMatch(text, /已执行|已修复|已恢复/)
})

test('交接摘要拒绝伪造内容、未知分支选项、非法目标和额外字段', () => {
  const base = {
    handbookId: 'pod-triage', handbookVersion: 'pod-triage/1',
    branchId: 'image-pull', optionId: 'manifest-unknown', target,
    recordedAt: Date.parse('2026-12-20T00:00:00+08:00'),
  }
  assert.equal(buildHandoffText({ ...base, fact: '伪造事实' }), null)
  assert.equal(buildHandoffText({ ...base, branchId: 'missing' }), null)
  assert.equal(buildHandoffText({ ...base, optionId: 'missing' }), null)
  assert.equal(buildHandoffText({ ...base, target: { ...target, pod: 'worker-8;rm' } }), null)
  assert.equal(buildHandoffText({ ...base, recordedAt: NaN }), null)
})
