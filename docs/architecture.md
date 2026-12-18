# OpsDesk 技术架构

V0.0 使用 Electron + React + TypeScript。下文把[产品规则 R1–R5](project.md)对应到实际代码。选型依据与重评条件见[方案审查](../tasks/review.md)，测试覆盖和现场缺口见[任务表](../tasks/todo.md)。

## 运行边界

```text
内置 Pod 手册 → React 单窗口 → 预加载桥 → 主进程校验 → 原生确认 → 系统剪贴板
                   ↑                                               ↓
             人工选择观察结果 ← 操作员在现有堡垒机会话核对、粘贴和执行
```

应用与服务器之间没有通信路径。现有客户端负责身份、连接、执行和审计。输出停留在原会话。操作员手选观察类别，应用无法判断终端焦点、执行成败或实际权限。

| 模块 | 当前职责 | 边界 |
| --- | --- | --- |
| [命令](../core/commands.ts)与[会话](../core/session.ts) | 纯 TypeScript。限定两种读取动作，校验目标、生成命令、签发和消费预览 ID | 无 Electron、DOM、文件、网络或 Shell 依赖 |
| [主进程](../desktop/main/index.ts) | 持有当前会话，加载内置页面，校验 IPC，显示确认框，等待剪贴板写入完成 | 不接受命令文本，不读取剪贴板，不调用终端 |
| [预加载桥](../desktop/preload/index.ts) | 通过 contextBridge 提供下文五个具名方法 | 不暴露 ipcRenderer、动态通道或 Node 对象 |
| [手册](../content/pod.ts)与[阅读器](../desktop/renderer/Library.tsx) | 内置 pod-triage/1 的四个章节、关键字和观察分支。标题、别名、正文按空白分词并做不区分大小写的包含匹配 | 内容随应用构建。用户输入不进入索引，正文只显示文本 |
| [排查界面](../desktop/renderer/main.tsx)与[判读](../desktop/renderer/Decision.tsx) | 收集参数、呈现完整预览、人工选择现象和证据、展示摘要 | 仅保留内存状态。无粘贴原始输出、自动诊断或执行入口 |

[普通文档](examples/pod-triage.md)可以独立阅读。文档与应用正文分别维护，[单元测试](../tests/triage.test.ts)核对两条命令，判读语义还需按案例复核。无需本地 HTTP 服务、常驻托盘、数据库或在线模型。

## 从预览到复制

1. **开始核对**　`begin()` 清除先前的核对和预览，提供固定检查 `kubectl config current-context`。操作员对照获准环境清单核实主机和身份。上下文同名无法证明指向同一集群。
2. **绑定目标**　`confirmTarget(expected, observed)` 先重置会话。仅在预期上下文合法、现场名称逐字相同时返回随机会话 ID。这个 ID 只表示用户通过本次手动核对。
3. **生成预览**　`preview(ticket, target)` 校验会话、当前上下文和三个目标字段，按固定词元生成单行文本。两种预览都只返回 `{ id, text }`。主进程另存目标副本与两分钟有效期，只保留最近一份预览。

   ```json
   { "context": "lab-a", "namespace": "demo", "pod": "worker-7" }
   ```

   ```text
   kubectl --context=lab-a --namespace=demo get pod worker-7 -o custom-columns=PHASE:.status.phase,REASON:.status.reason
   ```

4. **撤销**　参数编辑、进入判读、返回重选时调用 `invalidate()`。更换上下文还要重新开始核对。导航、重载、窗口销毁或渲染进程退出会使原会话失效。
5. **确认复制**　`copyPreview(id)` 仅接收预览 ID。主进程重建命令并核对全文，拒绝重复或并发消费。原生对话框显示范围与完整命令，默认取消。确认后再校验有效期和目标，先消费 ID，再等待纯文本写入完成，不带末尾回车。取消、过期、状态变化或失败后需重新预览。已发给操作系统的写入无法撤回。
6. **交还操作员**　成功只提示“已复制，请在目标会话复核”。失败时提醒剪贴板可能仍是旧内容。应用不读回、不清空、不模拟按键。用户在原客户端核对、粘贴并决定是否执行。
7. **人工判读**　React 按用户选择显示下一项证据或结束摘要，不经过 IPC。复制不会自动选择结果。回退丢弃后续推断。只有 Failed 时先补原因，驱逐时要找同期证据。镜像拉取问题另查容器等待原因及事件。未知、未执行或无权限均可停止。

### 目标约束

示例按受审计的 Bash 会话设计。只允许下列参数子集，全串匹配，无自动修剪、自由选项、模板求值或多行复制。超出支持范围时保留阅读路径。参照 [Kubernetes 命名规则](https://kubernetes.io/docs/concepts/overview/working-with-objects/names/)。

| 字段 | 支持的范围 |
| --- | --- |
| context | 1–64 个 ASCII 字母、数字、点、下划线或连字符，首字符为字母或数字 |
| namespace | 1–63 个小写字母、数字或连字符，字母开头、字母或数字结尾 |
| pod | 按点分段，每段 1–63 个小写字母、数字或连字符，两端为字母或数字，总长不超过 253 |

## 宿主防护与离线交付

- **进程隔离**　关闭 Node 集成，开启上下文隔离与沙箱。非持久会话的 `opsdesk://app/` 协议只提供入口 HTML、JS 和 CSS。限制 CSP 和页面剪贴板权限，拒绝外部请求、导航、新窗口、下载与额外权限。每条 IPC 核对发送窗口、主框架、入口 URL 和参数数量，核心再校验数据和状态。参照 [Electron 安全指南](https://www.electronjs.org/docs/latest/tutorial/security)。
- **交付**　[Windows 打包脚本](../scripts/windows.mjs)与 [macOS 打包脚本](../scripts/macos.mjs)分别使用锁定的 Windows x64 和 darwin-arm64 运行时，复用缓存前都校验 SHA-256。应用归档仅包含构建产物、入口清单和许可声明。V0.0 为未签名（Windows）或仅 ad-hoc 签名、未公证（macOS 本机试用）的便携原型，无自动更新、独立导入或回滚机制。摘要用于核对文件一致性，现场准入和发布者验证仍需独立完成。参照 [Windows 签名验证](https://learn.microsoft.com/en-us/windows/win32/seccrypto/using-signtool-to-verify-a-file-signature)。
- **剩余边界**　Windows 可能保存或同步[剪贴板历史](https://support.microsoft.com/en-us/windows/apps/using-the-clipboard)。现场策略未确认前只用合成参数，粘贴受限时保留阅读方式。

## 后续内容更新方案

独立更新需有单独审批渠道和足够的更新频率。届时考虑限长 JSON 封装 Markdown、步骤与元数据，脚本只供阅读。禁止原始 HTML、MDX、外部图片、可执行链接和任意命令模板。手册仅引用已审核动作 ID。新增动作需随应用评审权限、输出敏感度、成本及允许和拒绝样本。

可信签名或审批清单应绑定包 ID、修订号、兼容版本与摘要。在暂存区核对来源、大小、格式、重复 ID、引用、分支与降级授权。通过后整体激活，保留上一可信版本。失败或中断时继续使用旧版，无法验证时回到内置内容，避免混用新索引和旧正文。
