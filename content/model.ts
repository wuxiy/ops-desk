export type Topic = {
  id: string
  title: string
  keywords: readonly string[]
  body: readonly string[]
}

export type ActionParameter = {
  name: string
  label: string
  kind: 'context' | 'namespace' | 'pod'
  required: boolean
}

export type HandbookAction = {
  id: string
  title: string
  risk: 'read-only'
  permission: string
  supportedVersions: readonly string[]
  command: string
  parameters: readonly ActionParameter[]
  observations: readonly string[]
}

export type Outcome = { fact: string; missing: string; next: string }
export type BranchOption = {
  id: string
  label: string
  hint: string
  result: Outcome
  followUp?: string
}
export type Branch = {
  id: string
  label: string
  hint: string
  question: string
  options: readonly BranchOption[]
  guide?: string
}

export type Handbook = {
  id: string
  version: string
  title: string
  family: string
  keywords: readonly string[]
  ownerGuide?: string
  topics: readonly Topic[]
  actions: readonly HandbookAction[]
  branches: readonly Branch[]
}

export type ValidationIssue = { path: string; message: string }
export type ValidationResult =
  | { ok: true; value: Handbook }
  | { ok: false; issues: readonly ValidationIssue[] }

const identifier = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const actionIdentifier = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/
const version = /^[a-z][a-z0-9-]*\/[1-9][0-9]*$/
const safeCommand = /^[^\r\n;&|`$<>]+$/
const parameterKinds = new Set<ActionParameter['kind']>(['context', 'namespace', 'pod'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.length > 0 && value.every(isNonEmptyString)
}

function addRequired(record: Record<string, unknown>, key: string, path: string, issues: ValidationIssue[]) {
  if (!(key in record) || record[key] === undefined) issues.push({ path: `${path}.${key}`, message: '必填' })
}

function addText(record: Record<string, unknown>, key: string, path: string, issues: ValidationIssue[]) {
  if (!isNonEmptyString(record[key])) issues.push({ path: `${path}.${key}`, message: '必须是非空文本' })
}

function validateTopic(value: unknown, path: string, issues: ValidationIssue[]) {
  if (!isRecord(value)) {
    issues.push({ path, message: '必须是对象' })
    return
  }
  for (const key of ['id', 'title', 'keywords', 'body']) addRequired(value, key, path, issues)
  addText(value, 'id', path, issues)
  addText(value, 'title', path, issues)
  if (!isStringArray(value.keywords)) issues.push({ path: `${path}.keywords`, message: '必须是非空文本数组' })
  if (!isStringArray(value.body)) issues.push({ path: `${path}.body`, message: '必须是非空文本数组' })
  if (isNonEmptyString(value.id) && !identifier.test(value.id)) {
    issues.push({ path: `${path}.id`, message: '只能使用小写字母、数字和连字符' })
  }
}

function validateActionParameter(value: unknown, path: string, issues: ValidationIssue[]) {
  if (!isRecord(value)) {
    issues.push({ path, message: '必须是对象' })
    return
  }
  for (const key of ['name', 'label', 'kind', 'required']) addRequired(value, key, path, issues)
  addText(value, 'name', path, issues)
  addText(value, 'label', path, issues)
  if (!parameterKinds.has(value.kind as ActionParameter['kind'])) {
    issues.push({ path: `${path}.kind`, message: '必须是 context、namespace 或 pod' })
  }
  if (typeof value.required !== 'boolean') issues.push({ path: `${path}.required`, message: '必须是布尔值' })
}

function validateAction(value: unknown, path: string, issues: ValidationIssue[]) {
  if (!isRecord(value)) {
    issues.push({ path, message: '必须是对象' })
    return
  }
  for (const key of ['id', 'title', 'risk', 'permission', 'supportedVersions', 'command', 'parameters', 'observations']) {
    addRequired(value, key, path, issues)
  }
  addText(value, 'id', path, issues)
  addText(value, 'title', path, issues)
  addText(value, 'permission', path, issues)
  if (isNonEmptyString(value.id) && !actionIdentifier.test(value.id)) {
    issues.push({ path: `${path}.id`, message: '只能使用小写字母、数字、点和连字符' })
  }
  if (value.risk !== 'read-only') issues.push({ path: `${path}.risk`, message: '只能是 read-only' })
  if (!isStringArray(value.supportedVersions)) {
    issues.push({ path: `${path}.supportedVersions`, message: '必须是非空文本数组' })
  }
  if (!isNonEmptyString(value.command)) {
    issues.push({ path: `${path}.command`, message: '必须是非空文本' })
  } else if (!safeCommand.test(value.command)) {
    issues.push({ path: `${path}.command`, message: '必须是单行只读命令' })
  }
  if (!Array.isArray(value.parameters)) {
    issues.push({ path: `${path}.parameters`, message: '必须是数组' })
  } else {
    const names = new Set<string>()
    value.parameters.forEach((parameter, index) => {
      validateActionParameter(parameter, `${path}.parameters.${index}`, issues)
      if (isRecord(parameter) && isNonEmptyString(parameter.name)) {
        if (names.has(parameter.name)) issues.push({ path: `${path}.parameters.${index}.name`, message: '参数名重复' })
        names.add(parameter.name)
      }
    })
  }
  if (!isStringArray(value.observations)) {
    issues.push({ path: `${path}.observations`, message: '必须是非空文本数组' })
  }
}

function validateOutcome(value: unknown, path: string, issues: ValidationIssue[]) {
  if (!isRecord(value)) {
    issues.push({ path, message: '必须是对象' })
    return
  }
  for (const key of ['fact', 'missing', 'next']) addRequired(value, key, path, issues)
  for (const key of ['fact', 'missing', 'next']) addText(value, key, path, issues)
}

function validateBranch(value: unknown, path: string, issues: ValidationIssue[]) {
  if (!isRecord(value)) {
    issues.push({ path, message: '必须是对象' })
    return
  }
  for (const key of ['id', 'label', 'hint', 'question', 'options']) addRequired(value, key, path, issues)
  for (const key of ['id', 'label', 'hint', 'question']) addText(value, key, path, issues)
  if (isNonEmptyString(value.id) && !identifier.test(value.id)) {
    issues.push({ path: `${path}.id`, message: '只能使用小写字母、数字和连字符' })
  }
  if (value.guide !== undefined && !isNonEmptyString(value.guide)) {
    issues.push({ path: `${path}.guide`, message: '必须是非空文本' })
  }
  if (!Array.isArray(value.options) || value.options.length === 0) {
    issues.push({ path: `${path}.options`, message: '必须是非空数组' })
    return
  }
  const optionIds = new Set<string>()
  value.options.forEach((option, index) => {
    const optionPath = `${path}.options.${index}`
    if (!isRecord(option)) {
      issues.push({ path: optionPath, message: '必须是对象' })
      return
    }
    for (const key of ['id', 'label', 'hint', 'result']) addRequired(option, key, optionPath, issues)
    addText(option, 'id', optionPath, issues)
    addText(option, 'label', optionPath, issues)
    addText(option, 'hint', optionPath, issues)
    if (isNonEmptyString(option.id) && !identifier.test(option.id)) {
      issues.push({ path: `${optionPath}.id`, message: '只能使用小写字母、数字和连字符' })
    }
    if (isNonEmptyString(option.id)) {
      if (optionIds.has(option.id)) issues.push({ path: `${optionPath}.id`, message: '重复' })
      optionIds.add(option.id)
    }
    validateOutcome(option.result, `${optionPath}.result`, issues)
    if (option.followUp !== undefined && !isNonEmptyString(option.followUp)) {
      issues.push({ path: `${optionPath}.followUp`, message: '必须是分支 ID' })
    }
  })
}

export function validateHandbook(input: unknown): ValidationResult {
  const issues: ValidationIssue[] = []
  if (!isRecord(input)) return { ok: false, issues: [{ path: '', message: '必须是对象' }] }
  for (const key of ['id', 'version', 'title', 'family', 'keywords', 'topics', 'actions', 'branches']) {
    addRequired(input, key, '', issues)
  }
  for (const key of ['id', 'version', 'title', 'family']) addText(input, key, '', issues)
  if (isNonEmptyString(input.id) && !identifier.test(input.id)) issues.push({ path: '.id', message: '只能使用小写字母、数字和连字符' })
  if (isNonEmptyString(input.version) && !version.test(input.version)) issues.push({ path: '.version', message: '必须符合手册 ID/数字版本格式' })
  if (input.ownerGuide !== undefined && !isNonEmptyString(input.ownerGuide)) issues.push({ path: '.ownerGuide', message: '必须是非空文本' })
  if (!isStringArray(input.keywords)) issues.push({ path: '.keywords', message: '必须是非空文本数组' })

  const topicIds = new Set<string>()
  if (!Array.isArray(input.topics) || input.topics.length === 0) {
    issues.push({ path: '.topics', message: '必须是非空数组' })
  } else {
    input.topics.forEach((topic, index) => {
      const path = `.topics.${index}`
      validateTopic(topic, path, issues)
      if (isRecord(topic) && isNonEmptyString(topic.id)) {
        if (topicIds.has(topic.id)) issues.push({ path: `${path}.id`, message: '重复' })
        topicIds.add(topic.id)
      }
    })
  }

  const actionIds = new Set<string>()
  if (!Array.isArray(input.actions) || input.actions.length === 0) {
    issues.push({ path: '.actions', message: '必须是非空数组' })
  } else {
    input.actions.forEach((action, index) => {
      const path = `.actions.${index}`
      validateAction(action, path, issues)
      if (isRecord(action) && isNonEmptyString(action.id)) {
        if (actionIds.has(action.id)) issues.push({ path: `${path}.id`, message: '重复' })
        actionIds.add(action.id)
      }
    })
  }

  const branchIds = new Set<string>()
  if (!Array.isArray(input.branches) || input.branches.length === 0) {
    issues.push({ path: '.branches', message: '必须是非空数组' })
  } else {
    input.branches.forEach((branch, index) => {
      const path = `.branches.${index}`
      validateBranch(branch, path, issues)
      if (isRecord(branch) && isNonEmptyString(branch.id)) {
        if (branchIds.has(branch.id)) issues.push({ path: `${path}.id`, message: '重复' })
        branchIds.add(branch.id)
      }
    })
    input.branches.forEach((branch, index) => {
      if (!isRecord(branch) || !Array.isArray(branch.options)) return
      branch.options.forEach((option, optionIndex) => {
        if (!isRecord(option) || option.followUp === undefined || !isNonEmptyString(option.followUp)) return
        if (!branchIds.has(option.followUp)) {
          issues.push({ path: `.branches.${index}.options.${optionIndex}.followUp`, message: '引用了不存在的分支' })
        }
      })
    })
  }

  return issues.length ? { ok: false, issues } : { ok: true, value: input as Handbook }
}

export function assertValidHandbook(input: unknown): asserts input is Handbook {
  const result = validateHandbook(input)
  if (!result.ok) throw new Error(`无效手册内容：${result.issues.map(issue => `${issue.path} ${issue.message}`).join('；')}`)
}
