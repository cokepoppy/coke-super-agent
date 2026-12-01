# Chrome sandbox 与 Google 登录诊断（2026-12-01）

## 结论

- 截图顶部的 Chrome 警告对应租户桌面启动参数 `--no-sandbox`。API 在创建桌面容器时固定设置 `COKE_DESKTOP_CHROME_NO_SANDBOX=1`，桌面脚本据此追加该参数。
- 该参数会关闭 Chrome 的内部沙箱。Chrome 官方文档说明 `--no-sandbox` 会禁用全部沙箱层；截图中的警告属实。
- `--no-sandbox` 是明确需要修复的安全问题，但截图不能证明它是 Google 拒绝登录的唯一原因。Google 页面没有提供更具体的拒绝原因，本次没有重试 Google 登录或再次输入凭据。

## 已验证根因

- 直接移除 `--no-sandbox` 后，Chrome 在当前 Docker 默认 seccomp 和 `no-new-privileges` 下无法启动：日志显示 `unshare ... Operation not permitted`，最终退出码 134。旧记录中将 `--no-sandbox` 作为默认值，是因为 Docker 默认 seccomp 阻挡 Chrome 建立内部 namespace sandbox。
- 在一次性、无网络、非 root 的容器中，保留 `no-new-privileges`，沿用 Moby/Docker 默认 seccomp 规则，仅增加 `clone`/`unshare` 对 `CLONE_NEWUSER` 或 `CLONE_NEWPID` 的参数匹配规则后，Chrome 的 `chrome://sandbox` 显示 Namespace、PID namespace、Network namespace 与 Chrome Seccomp-BPF 均为 Yes，并显示 `You are adequately sandboxed.`。
- 这份规则保留 Docker 默认 allow-list 和 deny-by-default 行为；没有使用 `seccomp=unconfined`、`privileged` 或新增 Linux capabilities。Chrome sandbox 所需的 user namespace 会暴露更多内核 namespace 功能给该容器内的进程，这是开启 Chrome 原生沙箱所需的取舍。

## 实施

- 新租户容器保持 `no-new-privileges`，使用仓库内 `images/coke-super-agent-docker-desktop/chrome-seccomp.json`，并设置 `COKE_DESKTOP_CHROME_NO_SANDBOX=0`。
- `chromium-userns-seccomp-v1` 标签使 API 能识别并安全更新旧桌面容器。更新前校验容器租户身份、两个持久卷，并拒绝中断仍在运行的 DSH 任务；删除和重建容器时不删除卷。

## 公网部署后验证（2026-12-01）

- 修复提交：`6d28e8fcff8181f7be899aabb5267c0a4cc094c8`，已合入并推送 `main`，检查点为 `checkpoint-2026-12-01.2`。
- API-only release `.6` 已部署。公网 health 返回 `{"status":"ok","database":"ok"}`；匿名 session 仍为 401；3 个 `waiting_for_user` 任务保留。没有数据库迁移，也没有改动 VPS 隧道、MySQL、Cube 或 Docker Desktop。
- Alice 的租户桌面已由服务协调器重建并运行，保留 `/workspace` 和 `/var/lib/csa-agent-runtime` 持久卷。容器标签为 `chromium-userns-seccomp-v1`，环境为 `COKE_DESKTOP_CHROME_NO_SANDBOX=0`，Docker 仍启用 `no-new-privileges` 和自定义默认拒绝 seccomp。运行中的主 Chrome 进程没有 `--no-sandbox` 参数。
- 同一 seccomp 配置在一次性无网络容器中打开 `chrome://sandbox` 时，显示 Namespace、PID namespace、Network namespace、Chrome Seccomp-BPF 均已启用，并显示 `You are adequately sandboxed.`。
- 当前页面显示静态 UI `.4`，这是预期组合：本次 `.6` 只改 API 和容器创建配置，没有前端改动。重建后通过公网产品 UI 点击“云电脑”，noVNC 已重新连接，页面显示“浏览器可操作”；可见的租户 Chrome 打开在 `about:blank`，没有 `--no-sandbox` 安全警告。Chrome 提示 “Restore pages? Chrome didn't shut down correctly.”；没有点击 Restore，也没有恢复先前页面。
- Browser User 免登录网站点击验收尚未完成。
- 没有重试 Google 登录。该修复已移除截图中的 `--no-sandbox` 警告并恢复 Chrome 内部 sandbox，但不能保证 Google 会接受此自动化浏览器环境；Google 登录结果仍未验证。
