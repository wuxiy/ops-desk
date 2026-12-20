import { handbookContent } from '../content/pod.ts'
import { isTarget } from './commands.ts'
import type { HandoffRequest } from './commands.ts'
import type { Handbook } from '../content/model.ts'

const requestKeys = 'branchId,handbookId,handbookVersion,optionId,recordedAt,target'

function isHandoffRequest(input: unknown): input is HandoffRequest {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const value = input as Record<string, unknown>
  return Object.keys(value).sort().join(',') === requestKeys &&
    value.handbookId === handbookContent.id &&
    value.handbookVersion === handbookContent.version &&
    typeof value.branchId === 'string' &&
    typeof value.optionId === 'string' &&
    isTarget(value.target) &&
    typeof value.recordedAt === 'number' &&
    Number.isSafeInteger(value.recordedAt) &&
    value.recordedAt > 0 &&
    new Date(value.recordedAt).getTime() === value.recordedAt
}

export function buildHandoffText(input: unknown, handbook: Handbook = handbookContent): string | null {
  if (!isHandoffRequest(input)) return null
  if (input.handbookId !== handbook.id || input.handbookVersion !== handbook.version) return null
  const branch = handbook.branches.find(item => item.id === input.branchId)
  const option = branch?.options.find(item => item.id === input.optionId)
  if (!branch || !option) return null
  const time = new Date(input.recordedAt).toLocaleString('zh-CN', { hour12: false })
  return [
    'OpsDesk 交接摘要',
    `手册：${handbook.title}（${handbook.version}）`,
    `记录时间：${time}`,
    `目标：${input.target.context} / ${input.target.namespace} / ${input.target.pod}`,
    `判读：${branch.label} · ${option.label}`,
    `人工观察：${option.result.fact}`,
    `待核实：${option.result.missing}`,
    `下一步：${option.result.next}`,
  ].join('\n')
}
