import { assertValidHandbook } from './model.ts'
import type { Branch, Handbook } from './model.ts'
import { searchHandbooks } from './registry.ts'

export const ownerGuide = '核对控制者引用中的名称和 UID，沿 Pod → Job → CronJob 逐级追溯。缺少引用就停止，不凭名称推断归属。结合版本、时区和实际 Job 时间核实调度。'

export const handbookContent = {
  id: 'pod-triage',
  version: 'pod-triage/1',
  title: 'Pod 异常排查',
  family: 'Kubernetes',
  keywords: ['Kubernetes', 'K8s', 'kubectl', '手册'],
  ownerGuide,
  topics: [
    {
      id: 'session-check',
      title: '会话核对',
      keywords: ['上下文', 'context', 'current-context', '身份', '环境', '会话核对'],
      body: [
        '仅用于演练项目的测试环境。需要已授权的 Bash 会话、兼容的 kubectl 和目标 Pod 的读取权限。',
        '在堡垒机内核对主机和登录身份，再用 kubectl config current-context 查看上下文名称。同名上下文可能指向不同集群，还要和获准的环境清单核实。',
        '演练可使用上下文 lab-a、命名空间 demo 和 Pod worker-7。若现场是 lab-b 或无法核实，请停在这里。禁止粘贴时只阅读手册。',
      ],
    },
    {
      id: 'pod-status',
      title: 'Pod 状态',
      keywords: ['阶段', 'PHASE', 'REASON', 'Failed', '状态', '原因', '无权限', '对象消失', '未执行'],
      body: [
        '填入命名空间和完整 Pod 名称，核对命令中的目标。粘贴后再次确认会话和全文，再自行决定是否执行。',
        'PHASE 为 Failed 只表示失败。仅在 REASON 为 Evicted 时进入驱逐排查。其他原因需补查状态消息和同期事件。',
        '这两列不显示容器等待原因。ImagePullBackOff 需从同一容器的状态或事件另行确认。对象已消失、UID 改变或缺少权限时停止。',
      ],
    },
    {
      id: 'eviction',
      title: '驱逐排查',
      keywords: ['驱逐', 'Evicted', 'DiskPressure', '磁盘压力', '节点', '历史指标'],
      body: [
        '核对同一 Pod 的状态消息、节点和驱逐时间，再查对应时间段的节点事件或历史指标。',
        '当前 DiskPressure=False 只代表当前未报告磁盘压力。缺少事发时证据就保留原因待核，不推断已经恢复，也不据此清理对象。',
      ],
    },
    {
      id: 'image-pull',
      title: '镜像拉取',
      keywords: ['镜像拉取失败', 'ImagePullBackOff', 'ErrImagePull', 'manifest unknown', 'unauthorized', '证书', 'x509', '超时', '事件', 'Job', 'CronJob'],
      body: [
        'ImagePullBackOff 表示容器镜像拉取失败，正在退避重试。对照同一对象、容器和时段的事件，不能只凭该状态判断原因。',
        'unauthorized 需核对访问策略与服务账户。manifest unknown 需对照镜像发布记录。网络超时和证书错误分别核查。事件过期时补历史记录或下次获准观察。',
        ownerGuide,
      ],
    },
  ],
  actions: [
    {
      id: 'kubectl.current-context',
      title: '查看当前上下文',
      risk: 'read-only',
      permission: '已授权 Bash 会话即可读取当前 kubectl 上下文。',
      supportedVersions: ['kubectl 兼容版本'],
      command: 'kubectl config current-context',
      parameters: [],
      observations: ['上下文名称', '主机和登录身份', '与获准环境清单的对应关系'],
    },
    {
      id: 'kubectl.pod-status',
      title: '读取 Pod 阶段和原因',
      risk: 'read-only',
      permission: '需要目标命名空间中单个 Pod 的读取权限。',
      supportedVersions: ['Kubernetes 1.x'],
      command: 'kubectl --context={context} --namespace={namespace} get pod {pod} -o custom-columns=PHASE:.status.phase,REASON:.status.reason',
      parameters: [
        { name: 'context', label: '上下文', kind: 'context', required: true },
        { name: 'namespace', label: '命名空间', kind: 'namespace', required: true },
        { name: 'pod', label: 'Pod 名称', kind: 'pod', required: true },
      ],
      observations: ['PHASE', 'REASON', '对象是否仍存在', '权限是否足够'],
    },
  ],
  branches: [
    {
      id: 'eviction',
      label: 'Failed · Evicted', hint: 'Pod 被驱逐', question: '驱逐发生时有什么证据？',
      options: [
        {
          id: 'current-state',
          label: '只有当前状态', hint: 'DiskPressure=False',
          result: {
            fact: 'Pod 被驱逐，当前节点未报告磁盘压力。',
            missing: '事发时的节点事件和历史指标。当前状态不能证明当时的压力类型或已经恢复。',
            next: '按驱逐时间、节点和对象 UID，请监控维护人核对同期指标。保留对象和事件。',
          },
        },
        {
          id: 'concurrent-record',
          label: '有同期记录', hint: '状态消息、事件或历史指标',
          result: {
            fact: 'Pod 被驱逐，有同期记录可核查。',
            missing: '需要核实具体资源类型、事发时段和节点是否一致。',
            next: '比对 Pod 状态消息与相同节点、相同时段的事件和资源指标，只记录证据支持的结论。',
          },
        },
        {
          id: 'missing-history',
          label: '缺少历史证据', hint: '事件已过期或无法查看',
          result: {
            fact: '已观察到驱逐，历史证据不足。',
            missing: '事发时间、节点和对应的资源压力记录。',
            next: '转交监控维护人核对历史记录。没有证据时停止推断。',
          },
        },
      ],
    },
    {
      id: 'failed',
      label: 'Failed', hint: '原因不明或其他原因', question: '补查同一 Pod 的状态消息和同期事件后，看到了什么？',
      options: [
        {
          id: 'confirmed-evicted',
          label: '确认 Evicted', hint: '同一对象的原因字段已核实', followUp: 'eviction',
          result: {
            fact: '补查后确认 Pod 被驱逐。',
            missing: '驱逐时的节点压力类型尚未核实。',
            next: '核对驱逐时间、节点事件和同期指标。即使当前 DiskPressure=False，也不能据此认定历史原因。',
          },
        },
        {
          id: 'other-reason',
          label: '其他原因', hint: '原因字段不是 Evicted',
          result: {
            fact: 'Pod 阶段为 Failed，另有失败原因。',
            missing: '需要针对该原因的状态消息及对应事件。',
            next: '停止驱逐排查，按实际原因转交相应服务负责人核实。',
          },
        },
        {
          id: 'still-unknown',
          label: '仍无法确认', hint: '原因缺失或证据矛盾',
          result: {
            fact: '仅确认 Pod 阶段为 Failed。',
            missing: '同一 Pod 的原因字段、状态消息和同期事件。',
            next: '保留失败记录并补查历史证据。不能仅凭 Failed 判定驱逐。',
          },
        },
      ],
    },
    {
      id: 'image-pull',
      label: 'ImagePullBackOff', hint: '镜像拉取失败', question: 'PHASE 和 REASON 不显示容器等待原因。请另查同一容器、同一时段的事件，选择实际线索。',
      guide: ownerGuide,
      options: [
        {
          id: 'unauthorized',
          label: 'unauthorized', hint: '访问被拒绝',
          result: {
            fact: '镜像拉取事件显示 unauthorized。',
            missing: '仓库策略与服务账户关联是否匹配。',
            next: '请仓库维护人核对访问策略和服务账户关联，不读取或复制 Secret 内容。',
          },
        },
        {
          id: 'manifest-unknown',
          label: 'manifest unknown', hint: '找不到镜像清单',
          result: {
            fact: '镜像拉取事件显示 manifest unknown。',
            missing: '实际引用与发布记录中的镜像标识是否一致。',
            next: '对照发布记录核对镜像仓库、名称、标签或摘要。',
          },
        },
        {
          id: 'network-timeout',
          label: '网络超时', hint: 'timeout',
          result: { fact: '拉取事件显示网络超时。', missing: '事发时段的连通性记录。', next: '记录发生时段，转交网络维护人核实节点到仓库的连通性。' },
        },
        {
          id: 'certificate-error',
          label: '证书错误', hint: 'x509',
          result: { fact: '拉取事件显示证书错误。', missing: '对应时段的证书有效性和信任链。', next: '转交证书维护人核查有效期和信任链，不关闭校验。' },
        },
        {
          id: 'event-missing',
          label: '事件缺失或过期', hint: '无可用的错误详情',
          result: {
            fact: '观察到 ImagePullBackOff，缺少同期事件。',
            missing: '拉取错误详情。如需追溯任务，还需核实控制者引用。',
            next: '在下一次获准观察时查看事件或查询历史记录，暂不判断是凭据问题。',
          },
        },
      ],
    },
    {
      id: 'insufficient',
      label: '信息不足', hint: '未执行或无法确认', question: '目前是哪种情况？',
      options: [
        {
          id: 'not-executed',
          label: '未执行', hint: '尚未查询',
          result: { fact: '未执行，无查询结果。', missing: '尚无现场观察。', next: '需要继续时先核对目标会话及权限。' },
        },
        {
          id: 'permission-denied',
          label: '权限不足', hint: '无法查看目标',
          result: { fact: '当前权限不足。', missing: '目标 Pod 的授权观察结果。', next: '停止查询，按原流程核实读取权限，不扩大范围。' },
        },
        {
          id: 'object-changed',
          label: '对象消失或 UID 改变', hint: '同名对象可能已被替换',
          result: { fact: '无法确认仍是同一对象。', missing: '原对象的 UID 和历史状态。', next: '暂停排查，核对原对象的标识和发生时间，不使用替代对象推断。' },
        },
        {
          id: 'conflicting-evidence',
          label: '其他或相互矛盾', hint: '现有分支未覆盖',
          result: { fact: '当前证据无法支持判读。', missing: '同一对象和同一时段的一致证据。', next: '保留疑点，交由服务负责人复核。' },
        },
      ],
    },
  ],
} as const satisfies Handbook

assertValidHandbook(handbookContent)

export const handbook = handbookContent.title
export const version = handbookContent.version
export const topics: Handbook['topics'] = handbookContent.topics
export const actions: Handbook['actions'] = handbookContent.actions
export const branches: readonly Branch[] = handbookContent.branches

export function search(query: string) {
  return searchHandbooks([handbookContent], query).map(hit => hit.topic)
}

export type { Branch, Handbook }
