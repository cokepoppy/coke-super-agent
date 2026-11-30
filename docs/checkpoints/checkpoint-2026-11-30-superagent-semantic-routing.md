# Coke Super Agent checkpoint — 2026-11-30

## Deployed release checkpoint

- GitHub tag `checkpoint-2026-11-30.2` points to commit `f5e543b9b0f9b0c7221db4c1ac9fcf1871afc522`.
- That commit is the deployed API-only release `0.1.0-dev.20261130.3`. The release scripts are under `releases/0.1.0-dev.20261130.3/`; the directory contains deploy/rollback scripts and no large image artifacts.
- The deployed desktop image remains `csa-super-agent-desktop:20261130.1`.
- The feature branch is `codex/superagent-memory-project-routing`. It contains semantic routing diagnostics and the newer, not-yet-deployed DSH task-instruction change.

## Implemented and checked

- Tenant projects and explicit tenant-wide/project-scoped memories are stored in MySQL and loaded only after routing to a tenant project.
- Project routing prefers a unique exact name/keyword match, keeps explicit ambiguity unassigned, and otherwise uses a DeepSeek JSON classifier with a confidence floor and fail-closed validation.
- The DeepSeek classifier request disables thinking, uses a strict JSON example and records safe, categorized failure reasons without logging raw model output.
- A public UI run after release `.3` confirmed `no-project-match` for a request that did not match any of Alpha's three test fixtures. The non-match is the correct routing outcome, not a semantic-match pass.
- That same public UI run failed at the Harness layer: 40 tool calls (35 `computer_desktop`, 5 `computer_browser`), then step 41 exceeded the configured 40-step limit. It did not read project memory or complete the requested no-tool task. A Browser `press` completed; `fill` and `navigate` failed. The final page state was not checked.
- New local task-prompt guidance now tells DSH to honor explicit tool prohibitions, avoid guessing project memory when no unique project was selected, and ask for a project name or routing keyword. It does not disable any tool. The DSH bundle fingerprint now includes the task-prompt module.
- Verification on the feature branch: 9/9 focused tests passed, `npm run build` passed, and an in-memory esbuild bundle confirmed the prompt helper and policy text are included.

## Outstanding acceptance

- The changed DSH task prompt has not been built into a new Docker desktop image or deployed. Local Cube storage has 14 GiB free at 87% capacity; check capacity before a new image build. Do not prune or delete existing images as a shortcut.
- User warned that Chrome is not safe after the Google sign-in refusal. Further Chrome and cloud-desktop click tests are paused. Gmail's latest-five read and unsent progress draft have not happened; do not spoof or bypass Google's automation protection.
- GitHub issue #1, `E2E: reject boolean proactive interval values`, is a ready test fixture with acceptance steps. Its issue-to-branch-to-test-to-draft-PR flow has not been run through the public UI.
- No feature merge, PR, or additional release tag was created for the unshipped task-prompt change.
