# Coke Super Agent checkpoint — 2026-11-30

## Deployed release checkpoint

- GitHub tag `checkpoint-2026-11-30.2` points to commit `f5e543b9b0f9b0c7221db4c1ac9fcf1871afc522`.
- That commit is the deployed API-only release `0.1.0-dev.20261130.3`. The release scripts are under `releases/0.1.0-dev.20261130.3/`; the directory contains deploy/rollback scripts and no large image artifacts.
- The deployed desktop image remains `csa-super-agent-desktop:20261130.1`.
- The feature branch is `codex/superagent-memory-project-routing`. It contains semantic routing diagnostics, the not-yet-deployed DSH task-instruction change, a control-plane stop for unmatched project-memory retrieval requests, and automatic Google automated-browser refusal handoff detection.

## Implemented and checked

- Tenant projects and explicit tenant-wide/project-scoped memories are stored in MySQL and loaded only after routing to a tenant project.
- Project routing prefers a unique exact name/keyword match, keeps explicit ambiguity unassigned, and otherwise uses a DeepSeek JSON classifier with a confidence floor and fail-closed validation.
- The DeepSeek classifier request disables thinking, uses a strict JSON example and records safe, categorized failure reasons without logging raw model output.
- A public UI run after release `.3` confirmed `no-project-match` for a request that did not match any of Alpha's three test fixtures. The non-match is the correct routing outcome, not a semantic-match pass.
- That same public UI run failed at the Harness layer: 40 tool calls (35 `computer_desktop`, 5 `computer_browser`), then step 41 exceeded the configured 40-step limit. It did not read project memory or complete the requested no-tool task. A Browser `press` completed; `fill` and `navigate` failed. The final page state was not checked.
- New local task-prompt guidance now tells DSH to honor explicit tool prohibitions, avoid guessing project memory when no unique project was selected, and ask for a project name or routing keyword. It does not disable any tool. The DSH bundle fingerprint now includes the task-prompt module.
- The later public UI regression showed prompt-only guidance did not stop DSH from making 40 desktop/browser tool calls. The feature branch now recognizes explicit project-memory retrieval intent: if there is no unique project, the control plane records a visible clarification and completes the run without scheduling DSH. Ordinary tools and permission settings are unchanged.
- On an observed Google rejection page (`accounts.google.com` plus “Couldn't sign you in” and “this browser or app may not be secure”), Browser User now persists a user handoff, emits a warning trace, and returns a stop reason. Computer/browser actions inspect the current page before proceeding; existing handoff gates block subsequent desktop and Cube terminal actions. The prompt forbids retries and credential entry into that Chrome session. Unit tests cover detection and handoff-file output; no real browser run was performed after the warning.
- Verification on the feature branch: `npm run test:dsh-runtime` passed 28/28 tests, including ticket-context and project-memory plugin contracts; 12/12 route/prompt/guard tests and `npm run test:public-routing` 3/3 passed; `npm run build` and `git diff --check` passed. An API integration test now covers the project guard with a disposable empty-project tenant, but it was not run because `MYSQL_USER` / `MYSQL_PASSWORD` are unset in this shell.

## Outstanding acceptance

- The feature branch has not been deployed, and its DSH prompt change has not been built into a new Docker desktop image. Local Cube storage was last measured at 14 GiB free / 87% used; check current capacity before a new image build. Do not prune or delete existing images as a shortcut.
- User warned that Chrome is not safe after the Google sign-in refusal. Further Chrome and cloud-desktop click tests are paused. Gmail's latest-five read and unsent progress draft have not happened; do not spoof or bypass Google's automation protection. The screenshot is evidence that Google refused this browser session, not proof of host Chrome compromise.
- Computer Use surfaced no Safari browser session; its Safari app lookup timed out. No further Chrome tab was opened or operated. Gmail API access is not a substitute for the required visible UI E2E.
- GitHub issue #1, `E2E: reject boolean proactive interval values`, is a ready test fixture with acceptance steps. Its issue-to-branch-to-test-to-draft-PR flow has not been run through the public UI.
- At the time of this initial checkpoint, no feature PR or merge existed. A follow-up draft PR is recorded below; no merge, deployment, or additional release tag was made.

## 2026-11-30 follow-up: proactive interval validation and browser warning

- User explicitly warned that the Chrome sign-in path is not safe. No Chrome tab was opened or operated in this continuation. Do not retry Google sign-in or enter credentials in that automated tenant browser session.
- Read-only GitHub Issue #1 requires `intervalMinutes` to be a JSON number that is a safe integer from 1 through 10080; booleans and other JSON types must be rejected; Observe default and boundaries must remain valid; policy/API tests and build must pass; work in a tenant Cube issue branch; create a draft PR; do not merge or deploy.
- The current single feature branch now implements strict number-type validation in `src/server/proactive-policy.ts`. Regression coverage rejects `true`, `false`, `null`, strings, objects, arrays, fractions, out-of-range values and unsafe integers, while preserving both boundaries and the Observe default. API integration assertions were added for booleans, null and a numeric string.
- Verification in this continuation: proactive policy, project routing, semantic routing and context guard tests passed 12/12; `npm run test:dsh-runtime` passed 28/28; `npm run test:public-routing` passed 3/3; `npm run build` and `git diff --check` passed. API integration tests were not run because dotenv-loaded `MYSQL_USER`, `MYSQL_PASSWORD`, and the Alpha/Beta test passwords are unset. No shared MySQL database was started or modified.
- This is not yet the Issue #1 end-to-end workflow: changes are on the already-active feature branch, not an isolated branch created inside the tenant Cube workspace. The user's one-feature-branch-at-a-time rule remains in force. No merge or deploy was made.
- Gmail latest-five read and progress draft remain incomplete. The Gmail connector was not used as a substitute for the requested visible public-UI test.
- The strict interval validation code commit was pushed to `origin/codex/superagent-memory-project-routing`; subsequent checkpoint documentation updates are pushed on the same branch. Draft PR [#2](https://github.com/cokepoppy/coke-super-agent/pull/2) targets `main`, is open/draft, and has no reported checks. GitHub Issue #1 remains open. GitHub connector PR creation returned 403; the authorized local `gh` session created the draft PR. No merge, deployment, or additional release tag was made.

## 2026-11-30 follow-up: visible Google refusal handoff

- Code review found the task status card still told every `waiting_for_user` run to open the cloud computer and finish sign-in. That guidance was unsafe for the observed Google automation refusal.
- The status card now reads the selected run's `waiting_for_user` event. Google automation refusal renders a prominent danger alert that says the Agent stopped browser, desktop and terminal actions, forbids entering passwords or codes in that Chrome session, and points to a trusted user-operated browser or authorized connector. A generic waiting state no longer instructs the user to sign in before its reason has loaded. Ordinary login handoffs retain their specific reason.
- Added four pure presentation tests: Google refusal, normal sign-in handoff, missing event and unchanged working status. All 4/4 passed; `npm run build` and `git diff --check` passed. This UI change is not deployed or visually confirmed; Chrome remains unused.
