# Coke Super Agent 公网 E2E 检查点（2026-12-01）

- GitHub 仓库：`cokepoppy/coke-super-agent`
- 功能分支：`codex/superagent-memory-project-routing`
- 当前公网组合：静态 UI `0.1.0-dev.20261201.4` + API-only `0.1.0-dev.20261201.5`
- API commit：`7986d3d1f879178efb31f965623defc6bf3bc090`
- 主要验收记录：[`docs/superagent-public-e2e-2026-12-01.md`](../superagent-public-e2e-2026-12-01.md)

本检查点记录项目记忆路由、多阶段工具执行/页面刷新恢复、可见命令错误及恢复、主动 Trigger → Ticket → DSH Worker → Cube 工作区这几条公网真实点击链路的完成证据。Browser User 只读网页因用户明确要求不操作租户云 Chrome而未执行；本轮没有进行 Google 登录。

测试规则 `SA-E2E-01 Active Ticket to Cube 20261201` 已在触发一次后暂停。公网无源码修复需要追加；`.5` API 已包含项目上下文 guard 修复，当前静态 UI `.4` 本轮没有变化。因此本检查点不触发新的前端构建或服务重启。

`checkpoint-2026-12-01.1` 标签将指向包含本检查点文档的最终 Git commit。
