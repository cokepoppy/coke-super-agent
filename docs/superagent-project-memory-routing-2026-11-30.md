# Super Agent、Dots 与项目记忆路由评估

日期：2026-11-30（Asia/Shanghai）
实现分支：`codex/superagent-memory-project-routing`
上一个已推送检查点：`checkpoint-2026-11-30.1`

## 结论

DeepSeek 的 `dsh-superagent` 提供了可参考的主动 Agent 原型，不是可安全地直接安装进当前 Coke Super Agent DSH 容器的成品插件。它围绕一个 GitHub 仓库和可选飞书来源构建，包含 Trigger、Eval、Ticket、Mandate、Assignment、Executor、订阅和回复通道；仓库自己说明这是研究原型，部分文章设计尚未实现。[官方 README](https://github.com/deepseek-ai/dsh-superagent-prototype) [领域模型](https://github.com/deepseek-ai/dsh-superagent-prototype/blob/main/docs/001-domain.md)

部署手册要求它使用单独 DSH profile、GitHub agent 账号和自己的命令执行目录；worker 以操作者 OS 用户身份运行 `danger-full-access`。文档明确说命令 wrapper 和工作目录只是默认约束，不是安全边界。[官方部署说明](https://github.com/deepseek-ai/dsh-superagent-prototype/blob/main/docs/006-deployment.md) 因此不能把它的本机执行器直接放进 Coke Super Agent 当前受限的 DSH 容器。

本分支沿用可复用的控制面概念，并保留现有执行边界：TypeScript/MySQL 控制面识别任务项目、加载用户明确保存的记忆；DSH、桌面和 Chrome 仍在租户 Docker；bash 仍经现有接口进入该租户 Cube microVM。项目/记忆上下文通过只读 `superagent_project_context` 插件提供，不能增加工具权限。

## 对照

| 能力 | DeepSeek prototype | Coke Super Agent 当前实现 | 状态与限制 |
|---|---|---|---|
| Trigger 与 Router | GitHub/飞书 Source 规范化为 Trigger；按 Thread 合并评估 | 现有主动规则提供周期 Trigger；Web Chat 新任务进行项目路由 | 定时 Trigger 已有；GitHub/飞书/Webhook 事件入口尚无 |
| Eval / 意图识别 | 两阶段 gate + assessment；`observe` 先记录建议，`auto` 需要明确规则 | 按项目名称和用户配置关键词做确定性路由 | 唯一匹配才自动归类；多项目命中记为 ambiguous 且不归类；不是模型语义评估 |
| Ticket / 授权 | Ticket 保存不可变 Mandate；外部输入不能更改授权 | 定时 Active Ticket 已有规则授权快照；普通任务加入项目路由 trace | 主动规则执行仍沿用现有 Ticket 流程；本分支不自动批准外部写入 |
| Executor | 每个 Ticket 独立 DSH Session、工作目录、Git worktree；可以执行 GitHub/飞书工作 | 每个任务独立 DSH Session；Docker DSH 禁用本地 bash/文件工具，经 `computer_terminal` 使用租户 Cube workspace | 未接 GitHub Issue Source、agent 账号或 PR 回复通道；项目的 `owner/repository` 当前只是元数据 |
| 项目归档 | Prototype 范围只有一个受配置 GitHub 仓库 | 新增租户项目表，保存名称、说明、关键词和可选仓库 | 新建任务路由到唯一匹配项目，后续同 Thread 回复继承项目 |
| 持久记忆 | Prototype 文档描述 Session/Ticket 输入和工作目录；没有 Dots 式用户记忆管理产品 | 新增租户全局或项目级记忆，可创建、编辑、删除；Worker 只收到全局记忆及当前项目记忆 | 按 Dots 研究记录，记忆由用户明确保存，不从聊天自动提取；每次最多 20 条、最多 8,000 字符 |
| 控制与观察 | Panel 聚焦等人处理的 Ticket；Observe/Auto、stop 和恢复语义较完整 | 现有任务、活动、调试和周期规则 UI；新增路由阶段 trace 与项目标签 | 没有 prototype 的 GitHub/飞书 Panel、订阅图、Thread 多对多直通、独立 Watchdog 或跨来源信道 |

## Coke Dots 机制复用

Coke Dots 的主动研究材料把持续工作拆为任务控制面、持久调度、来源授权、事件去重、私有记忆、研究执行、活动/通知、审批审计和资源观测；用户笔记按租户明确管理，并在相关任务中作为背景传入。该产品决策避免把“向量召回”或聊天内容自动抽取误当作可靠记忆。[Dots 主动研究可行性](../../coke-dots/research/openai-dots-proactive-research-feasibility-2026-10-10.md) [Dots 研究索引与实现记录](../../coke-dots/research/README.md)

本分支复用了两条最容易验证的机制：

1. 显式、可编辑和可删除的租户记忆，并分为全局与项目级范围；执行任务时只传入同一 tenant 的全局记忆及已路由项目记忆。
2. 任务创建阶段留下可见、确定性的 Router 记录。恰好匹配一个项目时归档；未匹配或匹配多个项目时保持未归类，不凭相似度强行选项目。

记忆内容是背景资料，不会成为新授权。外部页面、文件或记忆不能解除 DSH 本地 bash 禁用，也不能更改 Ticket Mandate。

## 本分支实现与本地验证

- MySQL migration `006_projects_and_memory.sql` 增加租户项目、显式记忆和任务项目归属。
- Web UI 新增“项目与记忆”页，支持项目和记忆的创建、编辑、删除；可以登记 GitHub 仓库标识。
- 新任务从当前 tenant 的项目名/关键词确定性路由；任务详情显示项目标签，调试时间线记录 matched、ambiguous 或 unmatched。
- DSH Docker 运行时仅在存在关联项目或记忆时加载只读 `superagent_project_context` 插件；工具输出有字数上限，不记录记忆正文到调试日志。
- 项目与记忆继续由租户 ID 查询和修改；跨租户资源表现为不存在。
- 已通过：`npm run build`；`npm run test:dsh-runtime`（16/16）；`node --test src/server/project-routing.test.ts`（2/2）；`git diff --check`。
- 未运行：MySQL API 集成测试。当前工作区没有 `.env`，进程环境中也没有 API 测试所需的 Alice/Bob 测试密码；没有读取、打印或寻找其他凭证。
- 未部署：浏览器控制面本轮两次超时。没有通过公开页面验证新 UI，没有登录 Gmail、读取邮件或创建草稿。HTTP/构建结果不能代替网页点击验收。

## 网页点击验收用例

### E2E-PM-01：项目路由与项目记忆读取

1. Alice 在“项目与记忆”中创建 `Coke Dots`，配置 `Dots`、`云电脑` 路由词；在项目范围新增一条唯一测试记忆。
2. 使用聊天输入描述一个包含 `Coke Dots` 的研究任务。
3. 断言任务 UI 显示该项目；调试时间线出现 `intent.project.matched` 与 `context.project-memory.loaded`；DSH trace 显示 `superagent_project_context`；最终答案正确引用这条已保存记忆。
4. 编辑记忆并创建第二个任务，确认 Worker 读到新版本；删除记忆后再创建任务，确认工具输出已不含该记忆。
5. 以 Bob 登录并检查列表为空，不能读取或修改 Alice 的项目与记忆。

**状态：** 路由函数和 DSH 插件定向测试通过；真实数据库/API 与公网页面点击尚未验证。

### E2E-PM-02：歧义路由不猜项目

1. 建立 `Coke Dots` 与 `Coke Grok Bot` 两个项目，给两个项目配置相同关键词。
2. 提交同时包含两项目名称的聊天任务。
3. 断言任务保持未归类、调试时间线显示 `intent.project.ambiguous`，Worker 只收到全局记忆而没有任一项目的专属记忆。

**状态：** 纯路由函数有 ambiguous 测试；产品 UI/API 未验收。

### E2E-GMAIL-01：读最近邮件并保存未发送草稿

1. 在公开 Super Agent 页面发送任务：打开 Gmail，读取最近 5 封邮件的发件人、主题、日期和一句摘要；然后拟写一封说明 Coke Super Agent 当前进展的邮件草稿，收件人留空，不发送。
2. 只有当 Gmail 实际要求登录或验证码时才暂停，等待用户完成登录并告知已登录，再继续。
3. 在 Gmail UI 检查这 5 封邮件及草稿内容；确认未发送。

**状态：** 未执行。CUA 浏览器控制两次超时；本轮没有使用 Gmail API 或其他方式替代点击验收。

### E2E-GITHUB-01：Issue → 项目 → 分支 → 测试 → PR

1. 使用专用测试仓库中的明确 Issue；验证来源、发起者、项目归属、去重键和授权规则。
2. Ticket 在独立工作目录建立单一分支；读取原 Issue 后修改代码并运行项目测试。
3. 在公开产品 UI 查看 branch、diff、测试摘要和 PR 链接；仅准备可审查 PR，不自动合并。
4. 重放同一事件确认不会重复创建 Ticket/PR；向原 Issue 追加跟进，确认由正确 Ticket 处理；超出授权范围时停止并展示明确问题。

**状态：** 未实现。当前产品还没有 GitHub Source、Webhook/通知消费、Issue 身份策略、持久 Thread/Ticket 订阅或 agent GitHub 写入账号。登记 repository 字段不等于已经连上 GitHub，也不证明能够 checkout、push 或发 PR。需要先完成这些代码和授权边界，再做网页端到端测试。

## 当前边界

本分支已实现的是“项目名/关键词路由 + 用户明确维护的跨任务记忆上下文”，不是 DeepSeek prototype 的完整移植，也不是 Dots 完整复刻。Gmail、GitHub、飞书等事件来源、Eval 模型、Thread 订阅/恢复、多 Ticket 并发、GitHub worktree/PR、speculative discard、DSH `start/stop` 和外部 Watchdog 均未通过产品 UI 验收。下一步须恢复可用的网页登录控制，再运行 E2E-PM-01/02 和 E2E-GMAIL-01；GitHub 用例应待连接器与专用测试仓库可用后再执行。
