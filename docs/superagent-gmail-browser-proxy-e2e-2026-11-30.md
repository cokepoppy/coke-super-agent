# Gmail Browser E2E 网络阻塞与修复

日期：2026-11-30（Asia/Shanghai）

## 当前结论

2026-11-30 后续公开 UI 验收已跨过先前的 Cube 130408 阻塞，并确认 Docker 桌面实例更新到带代理的新镜像。云电脑 Chrome 现在能到达 Google 登录页，不再停留在 `ERR_TIMED_OUT`；Gmail 任务已按产品的登录接管流程显示为“等待你”。尚未读取邮件或创建草稿，因为 Gmail 需要用户在云电脑登录/完成验证。此前 run 因 microVM 信息查询返回 Cubelet 不健康而失败，根因和恢复记录见 [`cube-node-mysql-binlog-disk-full-2026-11-30.md`](cube-node-mysql-binlog-disk-full-2026-11-30.md)。

最初定位到的网络阻塞层是租户 Docker 桌面 Chrome 未配置出网代理。原 Alpha 桌面容器环境中没有代理；可视 Chrome 导航 `www.google.com` 显示 `ERR_TIMED_OUT`。同一容器显式经 `http://host.docker.internal:17891` 请求 Google `generate_204` 返回 HTTP 204（CONNECT 200），证明 Mac 的既有桌面代理桥可用。修复部署后，新的 Alpha 容器 `csa-super-agent-desktop:20261130.1` 已设置 `COKE_DESKTOP_PROXY_SERVER=http://host.docker.internal:17891`，可视 Chrome 实际到达 Google 登录页。

## 修复

- TypeScript 控制面读取 `CSA_DOCKER_DESKTOP_PROXY_SERVER`；macOS 未显式设置时使用现有 `http://host.docker.internal:17891` 桥，Linux 默认不设置。
- 仅将代理环境传给新建的租户 Docker 桌面容器。桌面启动脚本只给 Chrome 添加 `--proxy-server`；DSH、Cube microVM 和其他服务流量不变。
- 配置只接受无凭据、无路径的 HTTP(S)/SOCKS URL，避免把密码或令牌写入容器环境和 Chrome 命令行。
- Docker 桌面镜像构建显式打包更新后的 `/usr/local/bin/csa-desktop-session`，否则继承自旧基础镜像的脚本不会包含代理参数。
- 构建产物 `csa-super-agent-desktop:20261130.1` 为 Linux/ARM64，镜像 ID `sha256:9d53fdaf1f3257b2e232298e2356dbfb6c70ebc477806496fcec8942edb9b527`，DSH runtime key `a469c1125d6680642aa0b5345dee1418bff31f1803a6186b9477018f8da47dff`。容器内已检查到代理参数代码。该制品只留在本机 Docker，不放进 Git release 目录。

## 已运行检查

- 桌面代理配置单元测试：3/3 通过。
- `npm run test:dsh-runtime`：21/21 通过。
- `npm run test:public-routing`：3/3 通过。
- `npm run build`：TypeScript 与 Vite 生产构建通过。
- Shell 语法检查、`git diff --check` 和镜像内容检查通过。
- 镜像构建使用已有 runtime 缓存；Cube 专用数据卷仍约有 12 GiB 空闲。未删除任何旧镜像、数据或备份。

## 尚未完成的验收

Release `0.1.0-dev.20261130.1` 已部署并经公开 UI 创建新 Browser User 任务；本轮在 Google 登录页暂停并交给用户接管。用户完成登录后继续当前 waiting-for-user run，通过 `computer_browser` 读取 Gmail 最近五封邮件并只保存不发送的 Coke Super Agent 进展草稿。不得通过本地终端、Gmail API、连接器或其他路径读取/写入邮件。

另外，历史上有两个停留在 `waiting_for_user` 的北交所和淘宝任务；本轮保留其状态及共享桌面数据，不恢复或清理它们。
