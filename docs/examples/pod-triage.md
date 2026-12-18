# 手册样例 · Pod 异常时下一步查什么

版本 `pod-triage/1`。供纸面回放和普通文档对照使用。所有名称、时间和观察结果均为虚构。以下命令仅展示预期文本，未在目标集群验证。无需登录或执行即可完成回放。

**适用条件**　目标为演练项目、测试环境、上下文 `lab-a`、命名空间 `demo`、Pod `worker-7`。假设已有经授权的 Bash 会话及兼容的 kubectl，只做指定对象的读取。现场若不能确认工具版本、权限或资产来源，停在说明页。

## 1　先确认会话

核对堡垒机显示的目标主机和身份。以下检查只显示当前上下文名称，同名上下文可能指向不同集群，仍需对照获准的环境清单。

```text
kubectl config current-context
```

结果为 `lab-a` 且环境清单一致，才进入第 2 步。结果为 `lab-b`、空值或身份存疑时停止，在原客户端重新核实。手册不切换上下文。如禁止粘贴，只按现场规则阅览。

## 2　区分阶段和原因

核对命名空间与完整 Pod 名。操作员在已有会话粘贴后逐字复核，尤其注意窗口、上下文与目标。仅在确认无误后自行决定是否执行。

```text
kubectl --context=lab-a --namespace=demo get pod worker-7 -o custom-columns=PHASE:.status.phase,REASON:.status.reason
```

| 人工观察 | 去向 | 不能据此判断 |
| --- | --- | --- |
| `Failed` 且 `REASON=Evicted` | 进入第 3 步 | 具体是哪种资源压力或是否可以清理 |
| 只有 `Failed`，原因缺失或另有原因 | 补查同一对象的状态消息和同期事件。缺证据则转第 5 步 | 不将全部 Failed 归为驱逐 |
| 从容器等待原因或事件另见 `ImagePullBackOff` | 进入第 4 步。上面两列无法给出容器等待原因 | 不能直接归因于凭据 |
| 无权限、对象已消失、同名对象 UID 已变或结果矛盾 | 转第 5 步 | 不自动扩大到其他命名空间或替代对象 |

## 3　驱逐发生时有什么证据

从已有获准入口核对同一 Pod 的状态消息、节点和驱逐时间，再查对应时间段的节点事件或历史指标。记录具体消息支持的资源类型。若只能看到当前 `DiskPressure=False`，记录“当前未报告磁盘压力，事发时原因待核”。既不判定已自愈，也不给出删除建议。转第 5 步。

## 4　镜像为什么拉不下来

在已有入口查看同一对象、同一容器、同一时间段的事件。只在手册中选现象，不粘贴整段输出。

| 事件线索 | 下一项人工核实 |
| --- | --- |
| `unauthorized` | 确认仓库访问策略和服务账户关联是否匹配，不读取或复制 Secret 内容 |
| `manifest unknown` | 对照发布记录核对镜像仓库、名称、标签或摘要 |
| 超时或证书错误 | 分别转网络或证书责任人核查，保留发生时段 |
| 事件缺失或过期 | 取下一次获准观察到的事件或查历史记录，标记原因待核 |

如需定位定时任务，按控制者引用逐级核实 Pod → Job → CronJob 的名称和 UID。任一引用缺失就停止追溯。调度时间需结合集群版本、时区配置与实际 Job 时间确认。没有依据时不按名称推导归属或建议停用任务。

## 5　结束时留下什么

示例摘要为“10:20 观察到驱逐，11:00 节点未报告磁盘压力。缺 10:20 的节点历史指标，下一步由监控维护人核对。根因待确认，未做变更”。没有执行时直接记录“未执行”，不生成观察事实。

判读依据见 Kubernetes 的[上下文查询](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_config/kubectl_config_current-context/)、[字段输出](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_get/)、[Pod 阶段](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/)、[节点压力驱逐](https://kubernetes.io/docs/concepts/scheduling-eviction/node-pressure-eviction/)、[镜像拉取](https://kubernetes.io/docs/concepts/containers/images/)、[属主引用](https://kubernetes.io/docs/concepts/overview/working-with-objects/owners-dependents/)和 [CronJob 时区](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/)。这些资料描述上游行为，现场版本和可见字段仍需核对。

回到[产品规则](../project.md) · [技术契约](../architecture.md) · [验收任务](../../tasks/todo.md)
