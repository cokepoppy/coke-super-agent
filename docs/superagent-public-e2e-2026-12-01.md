# Coke Super Agent 公网 E2E 验收记录（2026-12-01）

## 验收环境与版本

- 验收入口：`https://codex.cokeagent.com/super-agent/`，使用已登录的公网产品 UI，通过页面点击、输入和状态展示完成；没有用 API、Playwright 或脚本替代产品 UI 验收。
- 静态 UI：`0.1.0-dev.20261201.4`。公网页面与本机发布指针 `/Users/shangguan/.local/share/coke-super-agent/current` 均指向 `.4`，页面加载 `index-BQcrPdyV.js` 和 `index-BE_qXS4U.css`。
- API：`0.1.0-dev.20261201.6`，commit `6d28e8fcff8181f7be899aabb5267c0a4cc094c8`。本机 API LaunchAgent 的工作目录和 `.6/state.json` 均指向该版本；公网 `/super-agent/health` 返回 `{"status":"ok","database":"ok"}`。
- `.5` 的项目上下文 guard 与 `.6` 的 Chrome 原生沙箱修复均为 API-only 发布，前端未变更，因此当前组合是 UI `.4` + API `.6`。`.6` 在 `17:46` 部署；本页记录的 Browser User 测试于 `18:11` 执行。Chrome 修复和验证细节见[诊断记录](chrome-sandbox-login-diagnosis-2026-12-01.md)。
- 项目记忆、计划/恢复、错误展示和主动规则任务在 API `.5` 上执行；`.6` 相比 `.5` 的应用代码改动仅涉及 Chrome seccomp 与租户 Docker 桌面重建/协调，没有改动这些功能路径。Browser User 测试在 `.6` 部署后执行，覆盖了新桌面配置及网页读取链路。
- 页面启用了调试模式，可见 MySQL 入队、路由、Cube microVM 检查、Docker DSH 启动、Harness 事件、远程工具结果及任务终态等关联事件。

## 点击验收结果

| 场景 | 公网运行 / 规则 | 结果与证据 |
| --- | --- | --- |
| 项目记忆与意图正向路由（API `.5`） | Run `6e514179-a9a6-4de0-89ba-717f497320fd` | 识别唯一项目 `E2E Coke Dots memory routing 20261130`，加载项目记忆，并只调用 `superagent_project_context`；未访问网页或写入数据。调试轨迹包含 `intent.project.matched` 与 `context.project-memory.loaded`。 |
| 项目记忆无项目负向路由（API `.5`） | Run `ada7c15b-005f-4a8d-967f-bab1fc02b634` | 未提供可唯一识别的项目时请求澄清，没有猜项目，也没有启动 DSH。调试轨迹为 `intent.project.unmatched` 后进入 guard。 |
| 多阶段计划与刷新恢复（API `.5`） | Run `554e4ba8-1b78-4602-99c8-c1273c096eec` | 先单独执行 `false` 并得到退出码 `1`，随后创建 `csa-e2e-recovery-20261201.txt` 并读回匹配；再执行 `sleep 20` 并再次读回匹配。运行中刷新页面后，同一 Run ID 恢复显示为工作中，最终显示已完成和文件产物。未访问外网。 |
| 明确命令错误与恢复（API `.5`） | Run `1bf2f3d3-3cd9-4286-89a3-b9f9146c6cc9` | 缺失文件 `cat csa-e2e-missing-20261201.txt` 只执行一次，页面最终答案明确列出“预期错误”、退出码 `1` 和 `No such file or directory`。随后创建 `csa-e2e-error-recovery-20261201.txt`，读回值 `CSA_ERROR_RECOVERY_20261201` 完全相等，大小 `27` 字节；任务状态为已完成，产物卡片可见。 |
| 主动事件 → Ticket → DSH Worker → Cube（API `.5`） | Run `df5a6159-f630-4e7c-bfa7-97e470f25baf` | 在公网“主动规则”页恢复规则 `SA-E2E-01 Active Ticket to Cube 20261201`，出现新的 Ticket 历史记录；规则授权范围被装载后，Docker DSH Worker 通过 `computer_terminal` 在 Cube 工作区创建 `active-event-proof-20261201.txt` 并精确读回 `CSA_ACTIVE_EVENT_TO_WORKER_20261201`，退出码 `0`、大小 `35` 字节。完成后立即暂停规则，避免继续触发。 |
| Browser User 只读网页（API `.6`） | Run `38243c7e-28ca-4338-aecb-40af02d7b572` | 通过公网 UI 提交只读任务，在租户 Chrome 打开北交所原文 `https://www.bse.cn/jygl_list/200029860.html` 并检查渲染页面。可见轨迹含 `cdp.command.start/complete`、`browser.navigate.complete`、`tool.complete` 和 `run.completed`（18:11:58）。任务报告标题/最新规则为“关于调整融资保证金比例等相关安排的通知”，发布日期 `2026-11-22`，文号“北证公告〔2026〕46号”，实施日期 `2026-11-30`；页面显示现行有效及自 11 月 30 日起施行。未登录、未输入账号或验证码、未调用 Terminal、HTTP 或 Gmail/API、未修改或上传数据。 |

## 结论与边界

- 覆盖结果横跨 API `.5` 的项目记忆路由正反例、多阶段工具计划与刷新恢复、明确错误展示与继续恢复、主动 Trigger 到独立 Ticket/Worker/Cube 工作区，以及 API `.6` 的 Browser User 北交所只读任务。当前公网组合为 UI `.4` + API `.6`。
- API `.6` 的应用逻辑差异只涉及 Chrome 原生沙箱与租户桌面重建；Browser User 任务在 `.6` 部署后执行并验证了该桌面路径。其余 E2E 没有在 `.6` 上重放；这些路径在 `.6` 中未改动。
- 预期命令错误不会把整个任务误判为失败；页面用“预期错误”段落展示退出码和 stderr，并与“恢复验证”、最终绿色完成状态及文件产物分开呈现。
- 主动规则在验收后处于暂停状态。命令侧验收只写入上述合成标记文件；Browser User 对北交所页面只读，没有登录、提交表单、上传数据或执行其他外部写入。
- Chrome 原生沙箱修复后，租户 Chrome 可用于获准的公开网页只读任务；这不等同于 Google 登录成功。按用户要求，没有重试 Google 登录、输入凭据或绕过 Google 拒绝。
- 上述结果是产品功能验收，不证明对 MicroVM 或宿主机的全面安全性，也不代表 DeepSeek 原文中尚未实现的所有自主 Agent 机制已通过测试。
