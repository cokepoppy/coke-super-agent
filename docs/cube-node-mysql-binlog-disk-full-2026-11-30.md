# Cube 节点根盘耗尽故障与恢复记录

日期：2026-11-30（Asia/Shanghai）

## 结论

这次 `CubeMaster returned error code 130408` 的直接原因是 Cube 节点根盘耗尽，导致 Cube 内部 MySQL 无法继续写 binary log、MySQL/Redis 健康检查失败，CubeOps 无法稳定保存节点状态，最终把 Cubelet 节点标为不健康。它解释了本轮任务无法启动时的 130408；它本身不证明此前所有 Chrome 或 Agent 运行缓慢都由同一原因造成。

故障发生时，`/` 为 15 GiB、100% 使用，仅余约 47 MiB；`/data/cubelet` 为 100 GiB、使用约 75 GiB、余约 26 GiB。Cube MySQL 的 Docker volume 在根盘上约 6.9 GiB，binlog 保留期为 2,592,000 秒（30 天）。MySQL 日志报告 `OS errno 28 - No space left on device`。当时 CubeOps 节点 `192.168.5.15` 显示 `HEALTHY=false`，CubeMaster `NODES_SCANNED=0/0`，租户调用返回 130408。

## 保全与恢复

1. 没有重启 Cube 节点，也没有停止、删除或重建租户 VM。
2. 将系统 journal 导出到专用数据卷：`/data/cubelet/diagnostics/20261130/cube-node-journal-before-mysql-binlog-recovery.export.zst`。归档大小 4.8 MiB，`zstd -t` 校验成功；随后把 journald 总占用压到 16 MiB 左右，为容器管理操作腾出临时空间。
3. 查询 MySQL binary log 配置与清单，确认 `SHOW REPLICA STATUS` 没有副本，活动文件为 `binlog.000021`。
4. 先将已关闭的 `binlog.000001` 至 `binlog.000020` 归档至 `/data/cubelet/diagnostics/20261130/cube-mysql-binlogs-closed-through-000020.tar.zst`。归档覆盖 20 个文件、原始数据约 5.98 GiB，压缩后约 120 MiB；`zstd -t` 成功且 tar 清单计数为 20。
5. 通过 MySQL 执行 `PURGE BINARY LOGS TO 'binlog.000021'`，只删除已归档的历史日志并保留当前活动日志；再执行 `SET PERSIST binlog_expire_logs_seconds=86400`，把自动保留期从 30 天调整为 24 小时。

恢复后根盘 `/` 使用 8.5/15 GiB（59%），可用 6.1 GiB；数据卷仍余约 26 GiB。MySQL 与 Redis 均 healthy；CubeOps 节点变为 `HEALTHY=true`；CubeMaster 扫描 `1/1` 个节点，能查询租户 sandbox 信息。两台原运行中的 VM 仍为 Up，另一台历史 VM 仍为 paused。全过程没有清除备份、容器镜像或租户文件。

## 公网 UI 端到端证据

在公开签入 UI 通过点击创建 Gmail Browser User 任务，Run ID `5c34ac46-8643-4155-ac34-cfe53b4f8f27`。可见调试时间线已通过 `computer.start`、复用租户 microVM、Docker DSH/桌面容器 ensure、桌面/CDP/noVNC 健康探测、Cube PTY 任务目录准备和 DSH 启动。旧 Alpha 桌面容器由 `csa-super-agent-desktop:20261129.16` 更新为 `csa-super-agent-desktop:20261130.1`，新容器带有 `COKE_DESKTOP_PROXY_SERVER=http://host.docker.internal:17891`。现有 Mac 代理桥对 Google `generate_204` 返回 HTTP 204。

更新后的云电脑 Chrome 已实际导航到 Google 登录页，不再显示此前的 Google `ERR_TIMED_OUT`。Gmail 当前需要用户登录；产品 UI 将该任务显示为“等待你”，提示在云电脑完成登录/验证码后回到任务发送后续指令。没有输入或索取凭据，没有读取邮件，也没有创建草稿。因此公网 UI 已验证 Cube 节点恢复、Docker 桌面镜像更新、Chrome 访问 Google 并正确暂停给用户接管；Gmail 登录后的最近五封邮件与未发送草稿仍待用户完成登录后验收。

## 后续检查

- 用户完成 Gmail 登录/验证后，继续当前 waiting-for-user 任务；只经 Coke Super Agent Browser User 操作 Gmail，读取最近 5 封并保存指定进展草稿，不发送。
- 后续监控 MySQL binlog 增长与 Cube 节点根盘余量，确认 24 小时过期策略实际持续清理；不要把诊断归档放回根盘。
- 如果再次高增长，评估把 Cube MySQL 数据持久卷迁到独立 `/data/cubelet` 文件系统，并保留迁移与回滚步骤；这次恢复没有迁移数据库。
