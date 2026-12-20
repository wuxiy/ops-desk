import { actions } from '../content/pod.ts'
import type { ContentSnapshot, ContentStoreResult } from './content-store.ts'

export type Target = { context: string; namespace: string; pod: string }
export type Preview = { id: string; text: string }
export type CopyResult = 'copied' | 'cancelled' | 'stale' | 'error'
export type HandoffRequest = {
  handbookId: string
  handbookVersion: string
  branchId: string
  optionId: string
  target: Target
  recordedAt: number
}
export type Bridge = {
  begin: () => Promise<Preview>
  confirmTarget: (expected: string, observed: string) => Promise<string | null>
  preview: (session: string, target: Target) => Promise<Preview | null>
  invalidate: () => Promise<void>
  copyPreview: (id: string) => Promise<CopyResult>
  copyHandoff: (request: HandoffRequest) => Promise<CopyResult>
  getContent: () => Promise<ContentSnapshot>
  importContentPackage: () => Promise<ContentStoreResult>
  rollbackContent: () => Promise<ContentStoreResult>
}

function actionCommand(id: string) {
  const action = actions.find(item => item.id === id)
  if (!action) throw new Error(`缺少手册动作：${id}`)
  return action.command
}

export const checkCommand = actionCommand('kubectl.current-context')
const podStatusTemplate = actionCommand('kubectl.pod-status')

export function validContext(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(value)
}

export function validNamespace(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/.test(value)
}

export function validPod(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 253 &&
    value.split('.').every(label => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
}

export function isTarget(input: unknown): input is Target {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const obj = input as Record<string, unknown>
  return Object.keys(obj).sort().join(',') === 'context,namespace,pod' &&
    validContext(obj.context) && validNamespace(obj.namespace) && validPod(obj.pod)
}

export function statusCommand(target: Target) {
  if (!isTarget(target)) throw new Error('无效的查询目标')
  return podStatusTemplate
    .replace('{context}', target.context)
    .replace('{namespace}', target.namespace)
    .replace('{pod}', target.pod)
}
