# Coke Super Agent 主动 Agent checkpoint

日期：2026-11-29（Asia/Shanghai）
功能分支：`codex/deepseek-superagent-proactive`
发布：`0.1.0-dev.20261129.13`
Docker DSH 镜像：`csa-super-agent-desktop:20261129.16`
Git tag：`checkpoint-2026-11-29.1`

## 架构边界

- TypeScript 控制面和 MySQL 按租户保存主动规则、occurrence、Ticket 和状态。Observe 是新规则默认模式，只记录触发，不启动模型任务；用户显式启用 Active 后才派发任务。
- DeepSeek Harness、Ticket 插件、桌面、Chrome、noVNC、Browser/Computer Worker 均运行在租户 Docker runtime 中。容器 DSH 的本地 Bash 和文件系统工具保持禁用。
- `computer_terminal` 继续经现有 TypeScript bridge 调用该租户的 Cube microVM。Cube 只提供远程命令执行与工作区，不安装 DSH runtime 或 SuperAgent 插件。
- 没有变更 Cube 节点、重建 Cube 镜像或重启 Cube 服务。

## 实现与修复

主动规则通过 Trigger 创建 occurrence；Active occurrence 会生成独立 run/thread Ticket，携带规则名称和授权范围快照。DSH 插件 `superagent_ticket_context` 只读当前 Ticket 的来源和授权范围，不执行命令、不联网、不新增工具权限。

真实浏览器验收定位到一次上下文透传缺陷：DSH child `launchEnv` 由 allowlist 构造，但遗漏 `CSA_SUPERAGENT_TICKET_CONTEXT`，导致插件报 context 缺失并未激活。修复为创建 child 环境后通过 `injectProactiveTicketContext` 注入序列化 Ticket context；无 Ticket context 时不注入。测试覆盖两种环境。

## 验收证据

- `npm run test:dsh-runtime`：13/13 通过。
- `npm run build`：通过（TypeScript 编译与 Vite 构建）。
- Docker DSH SDK import smoke：通过。
- 公开产品页面可见点击验收：
  - Observe 规则按分钟触发两次，只记录 `observed`，没有 run。
  - Active BSE 只读 Browser User 用例修复后成功两次，调用 `superagent_ticket_context` 并读取公开公告。读取结果包括“关于调整融资保证金比例等相关安排的通知”、北证公告〔2026〕46号、2026-11-22 发布、2026-11-30 实施、融资保证金最低比例 80%。
  - Active Cube Bash 用例成功一次，调用 `superagent_ticket_context` 和 `computer_terminal`，在远程工作区创建并读回 `proactive-ticket-cube-remote-proof.txt`，内容为 `COKE_SUPERAGENT_ACTIVE_CUBE_REMOTE_20261129`。
  - 所有三个验收规则均已暂停；没有遗留 queued/working 测试任务。
- 修复前两次 BSE Active run 曾完成页面阅读，但 Ticket 插件未激活。它们作为诊断记录保留，不计入修复后成功次数。
- `git diff --check`、release `.13` shell 语法检查：通过。

## 部署状态

- release `0.1.0-dev.20261129.13` 已部署并通过服务健康检查及 migration 5 检查。
- Alpha 租户 Docker 镜像为 `csa-super-agent-desktop:20261129.16`，Linux/ARM64，image ID `sha256:924a7b10a56860b19ce71d301c81d148fd80b20924f282d4c617ccf015e8d110`；Beta 租户未变更。
- release 目录只含 `deploy.sh` 和 `rollback.sh`，不包含镜像制品。
- 本次 Docker 构建通过 HTTP 代理，构建完成后专用数据卷仍有 11 GiB 以上可用空间；未清理历史备份。

## 来源边界与后续

设计映射和首版范围记录在 [`deepseek-superagent-proactive-design.md`](../deepseek-superagent-proactive-design.md)。公众号原文在调研时被验证码拦截；实现依据 DeepSeek 官方 prototype 仓库与文档，转载只作补充参考。

下一阶段再考虑 GitHub、邮件、Webhook 等事件 Source，以及多 Agent/Watchdog 等能力。新增功能仍先切单一功能分支；不可将 DSH 或插件装入 Cube microVM。
