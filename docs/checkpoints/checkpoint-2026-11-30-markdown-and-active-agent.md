# Coke Super Agent checkpoint: Markdown release and active-agent baseline

Date: 2026-11-30 (Asia/Shanghai)
Checkpoint tag: `checkpoint-2026-11-30.1`
Application release: `0.1.0-dev.20261129.14`
Public URL: https://codex.cokeagent.com/super-agent/

## Current release

- The chat activity timeline renders agent messages as Markdown, including headings, emphasis, lists, fenced and inline code, links, blockquotes and GFM tables. Raw HTML from messages remains disabled.
- The implementation was introduced on `codex/chat-markdown-rendering` at `97f1697`; release scripts were added at `6bea5a5`. Main now contains the implementation, release record and this checkpoint.
- Release `.14` deploys the static web application only. Public JavaScript and CSS hashes matched the release artifacts. Public page and health checks returned HTTP 200. The API remained healthy and was not restarted.
- The public route initially timed out because an old SSHD reverse-forward session held VPS loopback port 14331. Its specific session was terminated after correlating its listener, login key and inactive Mac client. The existing tunnel LaunchAgent reconnected automatically. Nginx was not changed. Detailed evidence is in [the Nov 29 release incident record](../dsh-browser-user-e2e-fix-2026-11-28.md).
- Release directory `releases/0.1.0-dev.20261129.14/` contains only `deploy.sh` and `rollback.sh`; build artifacts and logs stay outside the repository.
- Computer Use did not complete a screenshot-level verification for this Markdown release because the browser surface timed out. HTTP asset equality proves public delivery, not visible visual acceptance.

## Active-agent baseline

- The current control plane persists tenant proactive rules, occurrences, Tickets and status in TypeScript/MySQL.
- Observe records a trigger without starting an Agent run. Active dispatches a separate Ticket/run/thread.
- The read-only `superagent_ticket_context` plugin exposes the current Ticket's source and authorization snapshot to Docker DSH.
- DSH, desktop, Chrome, noVNC and Browser/Computer workers remain in tenant Docker. Cube microVM remains the remote Bash/workspace boundary through `computer_terminal`; DSH and the plugin are not installed in Cube.
- The 2026-11-29 public UI runs covered Observe with no run, Active Browser research on official BSE pages, and Active Cube workspace write/readback. See [the proactive checkpoint](checkpoint-2026-11-29-superagent-proactive.md) and [article mechanism coverage](../superagent-original-article-e2e-coverage-2026-11-29.md).

## Pending goal and acceptance

The next goal is to compare the DeepSeek Super Agent plugin's actual implementation with Coke Dots' proactive-work, memory and intent-routing mechanisms, then close gaps with visible product E2E. The Gmail case is to read the five newest messages and save an unsent draft summarizing this project. If Gmail requires sign-in, stop and wait for the user to sign in; do not enter credentials or send the draft.

Other planned cases include classifying an observed group/GitHub issue into the right project, creating scoped work, executing it in a feature branch, running checks and preparing a reviewable PR. This flow has not yet been proven end to end. Additional article mechanisms still needing evidence include persistent memory recall, speculative-work discard, true asynchronous start/stop, multi-channel sources, external watchdog, A2A, restart recovery and scale behavior.

## Validation evidence

- `npm run build`: passed for the Markdown feature and again during release `.14`.
- `git diff --check`: passed.
- Release `.14` verified local/public HTML and exact public JS/CSS SHA-256 matches; local API health remained 200.
- No claim is made here that Gmail was read, a draft exists, or the new active-agent cases passed.

