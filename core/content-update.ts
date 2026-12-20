import { createHash, createPublicKey, verify } from 'node:crypto'
import { validateHandbook } from '../content/model.ts'
import type { Handbook, HandbookAction } from '../content/model.ts'

export const CONTENT_PACKAGE_SCHEMA = 'opsdesk.content/v1'
export const MAX_PACKAGE_BYTES = 1024 * 1024
const MAX_TEXT_LENGTH = 8_192
const MAX_TOPICS = 64
const MAX_BRANCHES = 32
const MAX_OPTIONS_PER_BRANCH = 32
const packageIdPattern = /^[a-z][a-z0-9-]{2,63}$/
const semverPattern = /^\d+\.\d+\.\d+$/
const forbiddenContent = /https?:\/\/|!\[[^\]]*\]\([^)]*\)|\[[^\]]+\]\([^)]*\)|<[^>]*>|\{\{|\}\}/i

export type SignedContentPackage = {
  schema: typeof CONTENT_PACKAGE_SCHEMA
  packageId: string
  revision: number
  minAppVersion: string
  maxAppVersion: string
  issuedAt: string
  handbooks: readonly Handbook[]
  signature: { algorithm: 'ed25519'; keyId: string; value: string }
}

export type ContentUpdateOptions = {
  appVersion: string
  currentRevision: number
  builtIn: Handbook
  trustedKeys: Readonly<Record<string, string>>
}

export type ContentUpdateResult =
  | { ok: true; package: SignedContentPackage; handbook: Handbook; digest: string }
  | { ok: false; code: string; message: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function compareVersion(left: string, right: string) {
  const a = left.split('.').map(Number)
  const b = right.split('.').map(Number)
  for (let i = 0; i < 3; i += 1) {
    if (a[i]! !== b[i]!) return a[i]! < b[i]! ? -1 : 1
  }
  return 0
}

function isCompatible(appVersion: string, min: string, max: string) {
  return semverPattern.test(appVersion) && semverPattern.test(min) && semverPattern.test(max) &&
    compareVersion(min, max) <= 0 && compareVersion(min, appVersion) <= 0 && compareVersion(appVersion, max) <= 0
}

function exactKeys(value: Record<string, unknown>, expected: string) {
  return Object.keys(value).sort().join(',') === expected
}

function decodePackage(input: Uint8Array | string): { raw: string; value: unknown } | { error: string } {
  const bytes = typeof input === 'string' ? Buffer.byteLength(input) : input.byteLength
  if (bytes > MAX_PACKAGE_BYTES) return { error: '内容包超过 1 MiB 大小限制' }
  try {
    const raw = typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: true }).decode(input)
    return { raw, value: JSON.parse(raw) as unknown }
  } catch {
    return { error: '内容包不是有效的 UTF-8 JSON' }
  }
}

function unsignedPackage(value: Record<string, unknown>) {
  const { signature: _signature, ...unsigned } = value
  return unsigned
}

function validBase64(value: string) {
  if (!value || value.length > 256 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return false
  const normalized = value.replace(/=+$/, '')
  return Buffer.from(value, 'base64').toString('base64').replace(/=+$/, '') === normalized
}

function actionFingerprint(action: HandbookAction) {
  return canonicalize(action)
}

function sameAuditedActions(candidate: Handbook, builtIn: Handbook) {
  if (candidate.actions.length !== builtIn.actions.length) return false
  const expected = new Map(builtIn.actions.map(action => [action.id, actionFingerprint(action)]))
  return candidate.actions.every(action => expected.get(action.id) === actionFingerprint(action))
}

function inspectText(value: unknown, path: string, issues: string[]) {
  if (typeof value !== 'string') return
  if (value.length > MAX_TEXT_LENGTH) issues.push(`${path} 超过 ${MAX_TEXT_LENGTH} 字符`)
  if (forbiddenContent.test(value)) issues.push(`${path} 含有外链、HTML、MDX 或外部引用`)
}

function inspectHandbook(handbook: Handbook) {
  const issues: string[] = []
  if (handbook.topics.length > MAX_TOPICS) issues.push('topics 超过数量限制')
  if (handbook.branches.length > MAX_BRANCHES) issues.push('branches 超过数量限制')
  const inspect = (value: unknown, path: string) => inspectText(value, path, issues)
  inspect(handbook.id, 'id')
  inspect(handbook.version, 'version')
  inspect(handbook.title, 'title')
  inspect(handbook.family, 'family')
  inspect(handbook.ownerGuide, 'ownerGuide')
  handbook.keywords.forEach((value, index) => inspect(value, `keywords.${index}`))
  handbook.topics.forEach((topic, topicIndex) => {
    inspect(topic.id, `topics.${topicIndex}.id`)
    inspect(topic.title, `topics.${topicIndex}.title`)
    topic.keywords.forEach((value, index) => inspect(value, `topics.${topicIndex}.keywords.${index}`))
    topic.body.forEach((value, index) => inspect(value, `topics.${topicIndex}.body.${index}`))
  })
  handbook.branches.forEach((branch, branchIndex) => {
    inspect(branch.id, `branches.${branchIndex}.id`)
    inspect(branch.label, `branches.${branchIndex}.label`)
    inspect(branch.hint, `branches.${branchIndex}.hint`)
    inspect(branch.question, `branches.${branchIndex}.question`)
    inspect(branch.guide, `branches.${branchIndex}.guide`)
    if (branch.options.length > MAX_OPTIONS_PER_BRANCH) issues.push(`branches.${branchIndex}.options 超过数量限制`)
    branch.options.forEach((option, optionIndex) => {
      inspect(option.id, `branches.${branchIndex}.options.${optionIndex}.id`)
      inspect(option.label, `branches.${branchIndex}.options.${optionIndex}.label`)
      inspect(option.hint, `branches.${branchIndex}.options.${optionIndex}.hint`)
      inspect(option.result.fact, `branches.${branchIndex}.options.${optionIndex}.result.fact`)
      inspect(option.result.missing, `branches.${branchIndex}.options.${optionIndex}.result.missing`)
      inspect(option.result.next, `branches.${branchIndex}.options.${optionIndex}.result.next`)
    })
  })
  return issues
}

export function canonicalize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalize(value[key])}`).join(',')}}`
  }
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('不能规范化非有限数字')
  const result = JSON.stringify(value)
  if (result === undefined) throw new Error('不能规范化未定义值')
  return result
}

export function verifyContentPackage(input: Uint8Array | string, options: ContentUpdateOptions): ContentUpdateResult {
  const decoded = decodePackage(input)
  if ('error' in decoded) return { ok: false, code: 'invalid-json', message: decoded.error }
  let value: Record<string, unknown>
  if (!isRecord(decoded.value)) return { ok: false, code: 'invalid-shape', message: '内容包顶层必须是对象' }
  value = decoded.value
  if (!exactKeys(value, 'handbooks,issuedAt,maxAppVersion,minAppVersion,packageId,revision,schema,signature')) {
    return { ok: false, code: 'invalid-shape', message: '内容包字段不符合固定格式' }
  }
  if (value.schema !== CONTENT_PACKAGE_SCHEMA) return { ok: false, code: 'unsupported-schema', message: '不支持的内容包格式' }
  if (typeof value.packageId !== 'string' || !packageIdPattern.test(value.packageId)) {
    return { ok: false, code: 'invalid-package-id', message: '内容包 ID 不合法' }
  }
  if (typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision) || value.revision <= 0) {
    return { ok: false, code: 'invalid-revision', message: '内容包修订号不合法' }
  }
  if (value.revision <= options.currentRevision) {
    return { ok: false, code: 'revision-not-newer', message: '内容包修订号没有高于当前版本' }
  }
  if (typeof value.minAppVersion !== 'string' || typeof value.maxAppVersion !== 'string' ||
      !isCompatible(options.appVersion, value.minAppVersion, value.maxAppVersion)) {
    return { ok: false, code: 'incompatible-version', message: '内容包与当前应用版本不兼容' }
  }
  if (typeof value.issuedAt !== 'string' || !Number.isFinite(Date.parse(value.issuedAt))) {
    return { ok: false, code: 'invalid-issued-at', message: '内容包签发时间不合法' }
  }
  if (!isRecord(value.signature) || !exactKeys(value.signature, 'algorithm,keyId,value') ||
      value.signature.algorithm !== 'ed25519' || typeof value.signature.keyId !== 'string' ||
      typeof value.signature.value !== 'string' || !validBase64(value.signature.value)) {
    return { ok: false, code: 'invalid-signature', message: '内容包签名格式不合法' }
  }
  const publicKey = options.trustedKeys[value.signature.keyId]
  if (!publicKey) return { ok: false, code: 'untrusted-key', message: '内容包签名密钥不在信任清单中' }
  try {
    const valid = verify(null, Buffer.from(canonicalize(unsignedPackage(value))), createPublicKey(publicKey), Buffer.from(value.signature.value, 'base64'))
    if (!valid) return { ok: false, code: 'bad-signature', message: '内容包签名校验失败' }
  } catch {
    return { ok: false, code: 'bad-signature', message: '内容包签名校验失败' }
  }
  if (!Array.isArray(value.handbooks) || value.handbooks.length !== 1) {
    return { ok: false, code: 'invalid-handbooks', message: '当前版本只允许更新一个已审核手册' }
  }
  const handbookValue = value.handbooks[0]
  const handbookResult = validateHandbook(handbookValue)
  if (!handbookResult.ok) return { ok: false, code: 'invalid-content', message: '手册内容校验失败' }
  const handbook = handbookResult.value
  if (handbook.id !== options.builtIn.id || !handbook.version.startsWith(`${handbook.id}/`)) {
    return { ok: false, code: 'invalid-handbook-id', message: '内容包不能替换未审核的手册' }
  }
  if (!sameAuditedActions(handbook, options.builtIn)) {
    return { ok: false, code: 'action-changed', message: '内容包修改了未获准的动作、命令或权限' }
  }
  const issues = inspectHandbook(handbook)
  if (issues.length) return { ok: false, code: 'content-policy', message: issues.join('；') }
  const digest = createHash('sha256').update(decoded.raw).digest('hex')
  return { ok: true, package: value as unknown as SignedContentPackage, handbook, digest }
}
