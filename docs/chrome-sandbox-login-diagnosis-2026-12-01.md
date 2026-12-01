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

## 尚未验证

- 目前没有再次尝试 Google 登录。移除 `--no-sandbox` 和启用 Chrome 内部 sandbox 能消除截图中的安全警告并恢复浏览器沙箱，但不能保证 Google 会接受自动化浏览器环境。
- 公网部署后需在可见产品 UI 上做不需要登录的网站浏览验收，并确认桌面实际容器标签、Docker seccomp 配置和 `chrome://sandbox` 状态。
