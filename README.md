# OpsDesk

给隔离内网运维人员使用的离线工作台。按故障现象找到手册，核对目标，生成一条可检查的命令。操作员在已有堡垒机会话中执行，带着观察结果回到手册选择下一步。

**V0.0 原型** 使用 Electron、React 和 TypeScript，内置一份 Pod 排障手册。支持本地搜索、目标核对、参数校验、单行预览、确认复制和人工判读。应用不连接服务器，不执行命令，不保存排障记录。

## 试用

**macOS arm64**　本机试用构建：解压 `release/OpsDesk-0.0.0-darwin-arm64.zip` 后打开 `OpsDesk-darwin-arm64/OpsDesk.app`，或直接打开 `release/OpsDesk-darwin-arm64/OpsDesk.app`。仅支持 Apple 芯片，已做 ad-hoc 签名但未公证。若从本仓库的受控终端启动且环境带有 `ELECTRON_RUN_AS_NODE`，用 `env -u ELECTRON_RUN_AS_NODE open release/OpsDesk-darwin-arm64/OpsDesk.app` 打开，否则 Electron 会按 Node 模式退出。

**Windows x64**　当前提供未签名的便携原型。按现场软件准入流程核对[交付件摘要](tasks/todo.md)，完整解压 ZIP，进入 `OpsDesk-win32-x64` 运行 `OpsDesk.exe`。保留同目录的资源与运行库。使用端无需安装 Node.js 或 kubectl。Windows 云桌面实测仍待完成。

**纸面演练**　只用以下虚构数据，无需连接集群或粘贴到终端。确认复制会覆盖系统剪贴板。

1. 按 `/` 搜索 `镜像` 或 `ImagePullBackOff`。打开“镜像拉取”阅读说明，再返回排查。
2. 预期上下文保留 `lab-a`。现场填 `lab-b` 应停止，改填 `lab-a` 后点“已核对，继续”。
3. 填命名空间 `demo-b` 和 Pod 名称 `worker-8`。核对命令后点“复制命令”，在系统对话框复核全文。取消或预览超过两分钟后需重新预览。
4. 假设另从容器状态和同期事件得知 `ImagePullBackOff` 和 `manifest unknown`，依次选这两项。摘要应提示核对镜像发布记录。改选“事件缺失或过期”应提示补证。仅查询 Pod 阶段和原因无法得到容器等待原因。
5. 在摘要页点“复制交接摘要”，确认框只显示手册版本、目标、人工观察、待核实和下一步。取消不会写入剪贴板，确认后仍需在获准位置复核。
6. 侧栏底部点“内容更新”选择获准的签名 JSON 包。通过校验后会整体切换到新手册并清除当前排查状态。已有上一可信版本时可点“回退”。

## 开发和验证

开发机使用 Node.js 22.18+ 和 npm，本次使用 Node.js 24.12。首次安装依赖、启动 Electron 或跨平台打包时需要预备对应运行时，允许联网下载的步骤只在开发机进行。

```sh
npm ci
npm start
```

| 命令 | 结果 |
| --- | --- |
| `npm test` | 校验内容模型、签名内容包、快照激活与回退、手册检索、命令一致性、非法参数、过期预览、复制失败与判读路径 |
| `npm run build` | TypeScript 检查并构建到 `dist/` |
| `npm run test:e2e` | 构建并启动真实 Electron 窗口回放 A–D。测试替代原生确认框和剪贴板写入，不改动系统剪贴板 |
| `npm run package:win` | 构建并生成 `release/OpsDesk-win32-x64/`。本次另将整个目录压成 ZIP，摘要对应本次归档 |
| `npm run package:mac` | 在 macOS 上构建并生成 `release/OpsDesk-darwin-arm64/OpsDesk.app` 及 ZIP，摘要对应本次归档。ad-hoc 签名，未公证 |

macOS 打包后可直接回放 `.app`：

```sh
OPSDESK_EXECUTABLE="$PWD/release/OpsDesk-darwin-arm64/OpsDesk.app/Contents/MacOS/OpsDesk" node --test tests/desktop.e2e.mjs
```

## 方案与验收

| 想了解什么 | 入口 |
| --- | --- |
| 用户、操作流程、业务规则和首版范围 | [产品架构与项目约定](docs/project.md) |
| 哪些建议被保留，什么证据会改变选择 | [对抗性审查](tasks/review.md) |
| 进程权限、数据流、命令契约和离线更新 | [技术架构](docs/architecture.md) |
| 怎样用同一份材料对比普通文档与桌面端 | [Pod 排障手册样例](docs/examples/pod-triage.md) · [任务与验收](tasks/todo.md) |
| 如何接手本仓库 | [Agent 工作约定](AGENTS.md) |

## 复核项目文档

在 macOS 或 Linux 上使用 Python 3.9+ 和独立安装的 `w-project-memory`。从仓库根目录运行，按本机安装位置设置 `SKILL_DIR`。

```sh
TARGET="$(git rev-parse --show-toplevel)"
SKILL_DIR=/Users/wuxi/workspace/cywu/skills/skills/w-project-memory
python3 "$SKILL_DIR/scripts/project_memory.py" check "$TARGET"
python3 "$SKILL_DIR/scripts/project_memory.py" walk "$TARGET"
python3 "$SKILL_DIR/scripts/project_memory.py" walk "$TARGET" AGENTS.md tasks/todo.md docs/project.md docs/architecture.md docs/examples/pod-triage.md
```

三个命令应分别返回 0。它们只检查模板、占位符和指定文件之间的链接。内容仍需对照手册回放。Windows 安装、内存、剪贴板和真实业务验收单独记录。

采用 [Apache License 2.0](LICENSE)。
