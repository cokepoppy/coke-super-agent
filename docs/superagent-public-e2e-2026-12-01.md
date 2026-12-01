# Coke Super Agent 公网 E2E 验收记录（2026-12-01）

## 验收环境与版本

- 验收入口：`https://codex.cokeagent.com/super-agent/`，使用已登录的公网产品 UI，通过页面点击、输入和状态展示完成；没有用 API、Playwright 或脚本替代产品 UI 验收。
- 静态 UI：`0.1.0-dev.20261201.4`。公网页面与本机发布指针 `/Users/shangguan/.local/share/coke-super-agent/current` 均指向 `.4`，页面加载 `index-BQcrPdyV.js` 和 `index-BE_qXS4U.css`。
- API：`0.1.0-dev.20261201.5`，commit `7986d3d1f879178efb31f965623defc6bf3bc090`。本机 API LaunchAgent 的工作目录和 `.5/state.json` 均指向该版本；公网 `/super-agent/health` 返回 `{"status":"ok","database":"ok"}`。
- `.5` 是 API-only 发布，前端未变更，因此当前组合是 UI `.4` + API `.5`，并非公网仍运行 `.3` 的旧 API。新增项目上下文 guard 修复已在 `.5` API 上验收。
- 页面启用了调试模式，可见 MySQL 入队、路由、Cube microVM 检查、Docker DSH 启动、Harness 事件、远程工具结果及任务终态等关联事件。

## 点击验收结果

| 场景 | 公网运行 / 规则 | 结果与证据 |
| --- | --- | --- |
| 项目记忆与意图正向路由 | Run `6e514179-a9a6-4de0-89ba-717f497320fd` | 识别唯一项目 `E2E Coke Dots memory routing 20261130`，加载项目记忆，并只调用 `superagent_project_context`；未访问网页或写入数据。调试轨迹包含 `intent.project.matched` 与 `context.project-memory.loaded`。 |
| 项目记忆无项目负向路由 | Run `ada7c15b-005f-4a8d-967f-bab1fc02b634` | 未提供可唯一识别的项目时请求澄清，没有猜项目，也没有启动 DSH。调试轨迹为 `intent.project.unmatched` 后进入 guard。 |
| 多阶段计划与刷新恢复 | Run `554e4ba8-1b78-4602-99c8-c1273c096eec` | 先单独执行 `false` 并得到退出码 `1`，随后创建 `csa-e2e-recovery-20261201.txt` 并读回匹配；再执行 `sleep 20` 并再次读回匹配。运行中刷新页面后，同一 Run ID 恢复显示为工作中，最终显示已完成和文件产物。未访问外网。 |
| 明确命令错误与恢复 | Run `1bf2f3d3-3cd9-4286-89a3-b9f9146c6cc9` | 缺失文件 `cat csa-e2e-missing-20261201.txt` 只执行一次，页面最终答案明确列出“预期错误”、退出码 `1` 和 `No such file or directory`。随后创建 `csa-e2e-error-recovery-20261201.txt`，读回值 `CSA_ERROR_RECOVERY_20261201` 完全相等，大小 `27` 字节；任务状态为已完成，产物卡片可见。 |
| 主动事件 → Ticket → DSH Worker → Cube | Run `df5a6159-f630-4e7c-bfa7-97e470f25baf` | 在公网“主动规则”页恢复规则 `SA-E2E-01 Active Ticket to Cube 20261201`，出现新的 Ticket 历史记录；规则授权范围被装载后，Docker DSH Worker 通过 `computer_terminal` 在 Cube 工作区创建 `active-event-proof-20261201.txt` 并精确读回 `CSA_ACTIVE_EVENT_TO_WORKER_20261201`，退出码 `0`、大小 `35` 字节。完成后立即暂停规则，避免继续触发。 |
| Browser User 只读网页 | 未运行 | 按用户对租户云 Chrome 的明确安全指示，本轮没有操作云 Chrome、Browser User 或重试 Google 登录；也没有改用 Gmail API/HTTP。Browser User 只读网页验收仍待用户解除该限制后单独执行。 |

## 结论与边界

- 在当前公网 UI `.4` + API `.5` 上，项目记忆路由正反例、多阶段工具计划与刷新恢复、明确错误展示与继续恢复、主动 Trigger 到独立 Ticket/Worker/Cube 工作区的真实点击链路均通过。
- 预期命令错误不会把整个任务误判为失败；页面用“预期错误”段落展示退出码和 stderr，并与“恢复验证”、最终绿色完成状态及文件产物分开呈现。
- 主动规则在验收后处于暂停状态。测试只写入上述合成标记文件，没有外部网络访问或其他文件修改。
- Browser User 网页读取仍是唯一未执行的指定场景，因为当前的云 Chrome 安全禁令覆盖整个租户云浏览器会话，不仅是 Google 登录。
- 上述结果是产品功能验收，不证明对 MicroVM 或宿主机的全面安全性，也不代表 DeepSeek 原文中尚未实现的所有自主 Agent 机制已通过测试。
