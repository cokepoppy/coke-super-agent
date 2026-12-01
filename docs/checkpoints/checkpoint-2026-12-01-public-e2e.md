# Coke Super Agent 公网 E2E 检查点（2026-12-01）

- GitHub 仓库：`cokepoppy/coke-super-agent`
- 功能分支：`codex/superagent-public-e2e-browser`，已合并到 `main`；本状态记录于 `checkpoint-2026-12-01.6`。
- 当前公网组合：静态 UI `0.1.0-dev.20261201.4` + API-only `0.1.0-dev.20261201.6`。
- API `.6` commit：`6d28e8fcff8181f7be899aabb5267c0a4cc094c8`；公网 `/super-agent/health` 返回 `{"status":"ok","database":"ok"}`。
- 最新 E2E 记录：[`docs/superagent-public-e2e-2026-12-01.md`](../superagent-public-e2e-2026-12-01.md)。

本检查点覆盖公网真实点击链路：项目记忆匹配与未匹配路由、多阶段计划及刷新恢复、明确命令错误与恢复、主动 Trigger → Ticket → Docker DSH Worker → Cube 工作区，以及租户 Chrome 中使用 Browser User 只读打开北交所公告。前四类核心逻辑测试运行于 API `.5`；API `.6` 仅更改 Chrome 原生沙箱 seccomp 配置和桌面容器协调。Browser User BSE 任务在 `.6` 部署后完成，Run ID 为 `38243c7e-28ca-4338-aecb-40af02d7b572`，报告标题、文号、发布日期和实施日期，未登录或写入页面。

Chrome 曾以 `--no-sandbox` 启动的问题已在 `.6` 修复。Alice 租户桌面容器已按新的 Chrome seccomp profile 重建，持久卷保留；Chrome 不再带该参数，公网 noVNC 可见恢复为可操作状态。Google 登录本身没有重试，也没有输入凭据；它是否接受修复后的自动化浏览器仍未验证。

主动规则 `SA-E2E-01 Active Ticket to Cube 20261201` 验收后处于暂停状态。Browser User 的北交所测试只读；命令验收仅写入合成证明文件。此检查点没有部署新代码：产品 API `.6` 已先行部署，本次新增内容是 E2E/检查点文档。
