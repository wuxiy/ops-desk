import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handbook, handbookContent, search, topics, branches } from '../content/pod.ts'
import { searchHandbooks } from '../content/registry.ts'
import { validateHandbook } from '../content/model.ts'
import { checkCommand, statusCommand } from '../core/commands.ts'

test('当前 Pod 手册通过内容模型校验并声明只读动作', () => {
  const result = validateHandbook(handbookContent)
  assert.equal(result.ok, true)
  assert.equal(handbookContent.id, 'pod-triage')
  assert.equal(handbookContent.version, 'pod-triage/1')
  assert.deepEqual(handbookContent.actions.map(action => action.id), [
    'kubectl.current-context', 'kubectl.pod-status',
  ])
  assert.ok(handbookContent.actions.every(action => action.risk === 'read-only'))
  assert.equal(handbookContent.actions[0]!.command, checkCommand)
  assert.equal(statusCommand({ context: 'lab-a', namespace: 'demo', pod: 'worker-7' }),
    handbookContent.actions[1]!.command
      .replace('{context}', 'lab-a').replace('{namespace}', 'demo').replace('{pod}', 'worker-7'))
})

test('内容校验器报告重复 ID、缺失字段和危险命令', () => {
  const invalid = {
    ...handbookContent,
    topics: [handbookContent.topics[0], handbookContent.topics[0]],
    actions: [{ ...handbookContent.actions[0], command: 'kubectl get pod; rm -rf /' }],
    branches: undefined,
  }
  const result = validateHandbook(invalid)
  assert.equal(result.ok, false)
  if (result.ok) return
  const messages = result.issues.map(issue => `${issue.path} ${issue.message}`).join('\n')
  assert.match(messages, /topics\.1\.id.*重复/)
  assert.match(messages, /actions\.0\.command.*只读命令/)
  assert.match(messages, /branches.*必填/)
})

test('跨手册检索保留手册和章节归属，空查询返回全部章节', () => {
  const hits = searchHandbooks([handbookContent], 'K8s manifest unknown')
  assert.equal(hits.length, 1)
  assert.equal(hits[0]!.handbook.title, handbook)
  assert.equal(hits[0]!.topic.title, '镜像拉取')
  assert.equal(searchHandbooks([handbookContent], '  ').length, topics.length)
  assert.equal(searchHandbooks([handbookContent], '未收录的内容').length, 0)
})

test('旧内容导出保持检索和判读数量，分支引用使用稳定 ID', () => {
  assert.equal(search('CronJob').length, 1)
  assert.equal(branches.length, 4)
  assert.equal(branches.flatMap(branch => branch.options).length, 15)
  const followUp = branches.flatMap(branch => branch.options).find(option => option.followUp)
  assert.equal(followUp?.followUp, 'eviction')
})
