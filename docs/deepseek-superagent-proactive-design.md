# DeepSeek SuperAgent 主动能力适配方案

## 研究结论

**原文补充（2026-11-29）：** 此前调研时，公众号原文被验证码拦截，本文先按官方 prototype 文档完成了初步设计映射。现在用户提供了原文 PDF《Super-agent 设计探索：迈向更自主的 Agent 系统》（17 页），已逐页阅读正文与图示。原文明确是架构思路探讨，并非 DSH 现有功能清单；详细机制映射和公网网页 E2E 记录见 [`superagent-original-article-e2e-coverage-2026-11-29.md`](superagent-original-article-e2e-coverage-2026-11-29.md)。

DeepSeek 的 [DSH SuperAgent prototype](https://github.com/deepseek-ai/dsh-superagent-prototype) 是研究原型，不是可直接依赖的 npm 插件。它把 Source 事件经 Router/Eval 转成独立 Ticket，再派给独立 Worker；每个 Ticket 有自己的 DSH Session 和工作目录。原型要求先显式请求或书面规则授权；未知主动工作先只记录建议；网页、仓库等输入不能自行增加权限。部署示例让 Worker 使用操作者本机 Shell 与 `danger-full-access`，因此不能把原型的 Worker 预设照搬到 Coke Super Agent。

此前调研时，上游[设计文章](https://mp.weixin.qq.com/s/zoS7GlReWPhfCjENGxXCdg)被公众号验证码拦截，Computer Use 也拒绝了该地址；当时曾以[转载](https://chinamodelapi.com/zh/super-agent-design-deepseek)补充设计理解，并以 GitHub 原型仓库文档作为实现依据。2026-11-29 起，原文依据已更新为用户提供的 PDF，逐页阅读记录见本文所链接的 E2E 覆盖文档。转载只保留为历史研究线索，不再作为原文内容依据。

## 产品架构映射

```mermaid
flowchart LR
  U[租户网页 UI] --> C[TypeScript 控制面]
  C --> DB[(MySQL: 规则 / occurrence / Ticket)]
  C --> Q[现有租户任务队列]
  Q --> D[该租户 Docker: DSH Worker + Ticket 插件 + Browser / Computer]
  D -->|computer_terminal HMAC bridge| A[TypeScript Cube adapter]
  A --> M[该租户 Cube microVM: Bash / Python / Node / 工作区]
```

TypeScript 控制面作为 Router 与 Trigger 调度器，周期扫描 MySQL 中的规则。默认 `Observe` 只写 occurrence，不调用模型。用户显式选择 `Active` 后，定时 occurrence 会创建一条独立 run/thread，作为 Ticket 进入现有租户队列。任务继续由租户 Docker 中的 DeepSeek Harness 执行；规则快照和 Ticket 元数据通过受限的 `superagent_ticket_context` DSH 插件提供给 Worker。插件只返回当前 Ticket 的来源和授权范围，不执行命令、不联网，也不开放新的工具权限。

容器内 DSH 的本地 Bash、PowerShell、文件系统和工作目录工具保持禁用。`computer_terminal` 仍通过当前 TypeScript 应用桥接到该租户 Cube microVM。DSH SDK、Ticket 插件、桌面、Chrome、noVNC 和 Browser/Computer Worker 均不进入 Cube guest；Cube 仍只提供每租户的远程执行与持久工作区。

## 首版行为

- 每条规则属于一个租户，包含名称、明确的任务授权文本、分钟间隔、`Observe` 或 `Active` 模式、启停状态和下次触发时间。
- 最短间隔为 1 分钟，最长为 7 天。新规则默认 `Observe`，不会因创建规则而立即启动 Agent。
- MySQL 事务配合行锁和 `(rule_id, scheduled_for)` 唯一键，避免多 API 实例重复处理同一触发。错过多个周期只产生一次补记，并推进到下一个未来周期。
- Worker 每个 Ticket 使用现有的独立 DSH thread/session 和 Cube task workspace。规则发生编辑后，不会改变已创建 Ticket 的 `rule_name` 和 `mandate` 快照。
- 同一规则存在 queued、working 或 waiting-for-user Ticket 时，后续触发记为 `skipped_busy`，避免持续堆积或重复外部动作。
- DSH 收到明确的 Ticket 边界，并被要求把网页、搜索结果、文件和工具输出视为不可信数据；不得借这些数据扩展任务。规则未明确授权的外部发送、购买、发布、删除或登录动作应停止并请求用户决定。
- 主动规则页显示规则、下次触发、Observe/Active 状态、触发历史、排队的 Ticket 和跳过原因；run trace 会串联 Router 创建 Ticket、加载授权快照和 Docker DSH 执行阶段。
- 规则、occurrence 和 run 查询始终按登录 session 的 tenant ID 过滤。写接口要求同源请求。

## 首版不包含

首版 Trigger 只有时间间隔，不接 GitHub、飞书、Webhook、邮件或系统通知；暂不实现文章所述 speculative execution、事件订阅线程、独立 Watchdog、跨来源全局记忆和消息分发。实现先验证最小的 Trigger → Ticket → Worker → 人类可见结果链路，再根据真实使用情况增加 Source。

## 验收重点

1. Observe 触发只生成记录，不生成 run 或模型调用。
2. Active 触发生成独立 Ticket，完成后能从规则页打开对应任务。
3. 多进程重复扫描不会创建重复 Ticket；规则有未完成任务时会跳过本轮。
4. Alice 与 Bob 不能读取、修改或删除对方规则或 occurrence。
5. 真实 DSH 任务必须在公开产品页面中创建规则并等待定时触发；Worker 使用 Browser User 阅读公开网页后返回已观察到的标题或规则，不提交表单或执行未经该规则授权的外部写入。
6. 构建、发布脚本只含必要脚本，不把大型镜像制品写进 Git。

## 2026-11-29 实施与验收记录

- Active 规则与 Observe 规则均通过产品公开页面创建和操作。Observe 用例触发两次，只留下 `observed` occurrence，没有创建 run；BSE 公告页只读浏览器规则完成两次验收；Cube Bash 规则通过 `computer_terminal` 在 Cube 远程工作区写入并读回指定 marker。三个测试规则现均已暂停。
- BSE 浏览器用例初次暴露了 Docker DSH 子进程启动环境的 allowlist 漏传问题：主任务环境中有 Ticket context，但创建 DSH child `launchEnv` 时没有复制 `CSA_SUPERAGENT_TICKET_CONTEXT`，导致 Ticket 插件不激活。修复是在 `scripts/cube/dsh-runtime/run-task.mjs` 组装 child 环境后调用 `injectProactiveTicketContext`，由 `scripts/docker/dsh-runtime/superagent-ticket-plugin.mjs` 在有 context 时序列化注入；无 context 时保持原行为。定向测试覆盖了有 context 和无 context 两种情况。
- 修复后两次真实 Active Browser 任务都调用了 `superagent_ticket_context`，并通过 Docker DSH 的 Browser User 阅读北交所公开公告；结果识别到公告标题、公告编号、发布日期、实施日期和融资保证金最低比例。另一个 Active 任务调用 `superagent_ticket_context` 与 `computer_terminal`，通过 Cube microVM 的远程 Bash 接口创建并读回 `COKE_SUPERAGENT_ACTIVE_CUBE_REMOTE_20261129`。这些任务均从公开产品 UI 发起并显示完成状态。
- 验证：`npm run test:dsh-runtime` 通过 13/13；`npm run build` 通过；Docker DSH SDK import smoke 通过；release `.13` 脚本语法与 `git diff --check` 通过。此次修复没有在 Cube guest 安装 DSH 或插件，也没有重启、重建 Cube 节点。
- 发布状态：TypeScript 应用 release `0.1.0-dev.20261129.13` 已部署，Alpha 租户使用 Docker 镜像 `csa-super-agent-desktop:20261129.16`（Linux/ARM64，镜像 ID `sha256:924a7b10a56860b19ce71d301c81d148fd80b20924f282d4c617ccf015e8d110`）。Beta 租户保持原镜像。release 目录只含部署和回滚脚本。
- 首次 BSE 任务在修复前完成了网页读取，但没有激活 Ticket 插件；该失败记录保留作诊断证据。修复后两次 BSE 浏览器任务与一次 Cube Bash 任务成功；最终 checkpoint 以修复后结果为验收依据。
- 来源更新：本节记录的是先前调研阶段未能直接读取公众号原文的情况。用户于 2026-11-29 提供原文 PDF 后，已经直接阅读并据此补充机制分析及网页 E2E 覆盖；现行详细记录见 [`superagent-original-article-e2e-coverage-2026-11-29.md`](superagent-original-article-e2e-coverage-2026-11-29.md)。
