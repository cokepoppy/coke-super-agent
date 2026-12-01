# Coke Super Agent UI baseline against Dots

Date: 2026-12-01
Branch: `codex/superagent-memory-project-routing`

## Reference evidence

The page structure and CSS measurements come from the local Coke Dots implementation, which is the closest inspectable reference in this workspace:

- `/Users/shangguan/Documents/home2026/coke-dots/src/web/shell-replica.css`: 44 px icon rail, 224 px task sidebar, and a 49 px top bar.
- `/Users/shangguan/Documents/home2026/coke-dots/src/web/context-panel.css`: 270 px context panel on desktop, 230 px below 900 px, stacked beneath chat below 700 px.
- `/Users/shangguan/Documents/home2026/coke-dots/research/dots-chat-computer-artifact-ux-2026-10-14.md`: conversation plus right context panel, a separate cloud computer surface, and deliberate control handoff.
- `/Users/shangguan/Documents/home2026/coke-dots/research/frames/john-aspinall-v2-0540-chrome-live.png`: 2940 × 1912 source-video composite showing the conversation and context panel. It is useful for structure, but compression and unknown source viewport mean it cannot establish exact product CSS pixels.

CSS in the local Dots implementation is therefore used for dimensions; the video capture is used only to confirm page composition and content hierarchy.

## Page-by-page target

| Surface | Dots reference behavior | Coke Super Agent target |
| --- | --- | --- |
| Tasks / chat | Recent tasks in a dedicated sidebar; conversation remains the main work surface; selected conversations show context at right. | 44 px icon rail + 224 px recent-task sidebar; 49 px top bar; selected tasks show a 270 px context panel with computer, recent activity, project, and output summary. |
| Activity | Activity is a distinct work surface; selecting an item returns to its conversation. | Keep Activity in the icon rail. Selecting a run opens its chat thread. Debug details remain in the activity surface. |
| Active rules | Dots separates scheduled/background work from conversation and lets users inspect work through Activity. | Keep Super Agent's proactive rules as a primary surface. Keep the page focused on rules and trigger history. |
| Cloud computer | The computer is a separate surface. Opening it is distinct from handing over control. | Keep the Linux desktop as a separate surface and let its iframe fill the available work area. Keep connection/retry/open-window actions in its toolbar. |
| Projects, memory, and source connections | Dots keeps profile and connected-app controls behind the account/profile area rather than making each preference a primary workspace. | Keep tenant-scoped projects/memory and source connections behind the account menu. GitHub Issue webhook configuration remains available there as a secondary surface, not a primary navigation item. |

## Measured shell target

At a 1440 px desktop viewport, the target navigation width is 268 px total (44 px rail + 224 px sidebar). A selected task reserves 270 px for context, leaving about 902 px for the chat surface before its own inner padding. The top bar is 49 px high. At widths below 900 px the context panel narrows to 230 px; below 760 px the recent-task sidebar hides, the icon rail stays at 44 px, and task context stacks below chat.

The rendered Super Agent fixture reports these same desktop bounds: rail 44 px, sidebar 224 px, top bar 49 px, and selected-task context 270 px. At a 390 px mobile viewport it reports a 44 px rail, hidden recent-task sidebar, and stacked context panel. Screenshots below were captured from a temporary local mock service with a synthetic user/task; they do not contain live tenant data.

### Rendered screenshots

![Coke Super Agent chat and right context panel at 1440 × 900](evidence-2026-12-01-chat.png)

![Coke Super Agent mobile chat at 390 × 844](evidence-2026-12-01-mobile.png)

![Active Agent rules without a GitHub workspace entry](evidence-2026-12-01-proactive.png)

![Account menu with project/memory and source integrations](evidence-2026-12-01-account-menu.png)

![Account menu anchored to the top-right avatar](evidence-2026-12-01-topbar-account-menu.png)

![GitHub Issue configuration opened from the account menu](evidence-2026-12-01-github-sources.png)

## Interaction checks

1. New Task and Task icons open the chat surface; selecting a recent task highlights it and loads its activity.
2. Context actions open the Linux computer, Activity, and project/memory view.
3. The bottom account control and top-right avatar open a profile menu positioned beside the trigger; Projects and Memory opens its existing tenant-scoped manager; source connections open GitHub Issue setup; sign-out remains available there.
4. GitHub Issue configuration displays webhook setup and delivery history; Back returns to Active Rules. No GitHub item appears in the workspace navigation or on the Active Rules page.
5. Cloud Computer remains a full-width work surface without adding Agent Runtime or GitHub controls to the desktop.

## Verification status

- `npm run build`: passed after the navigation and layout changes.
- `git diff --check`: passed.
- Local isolated-browser interactions passed for New Task, recent task selection, context actions, Activity, Active Rules, GitHub source entry/back, both account-menu triggers, Projects and Memory, and Cloud Computer. The temporary fixture returns synthetic JSON and does not exercise live authentication, database state, or production services.
- Pixel-perfect parity is not claimed from the YouTube composite. The source CSS dimensions above are the measured baseline; remaining differences include Coke Super Agent branding and feature-specific task/status cards. Matching product screenshots from the same CSS viewport would be needed for a literal pixel-difference score.

## Remaining visual differences

- The measured shell proportions and conversation/context composition follow Dots, but the Coke Super Agent wordmark, icon glyphs, colors, and typography are still product-specific rather than exact asset-level copies.
- Task status, debug controls, downloadable artifacts, project/memory details, and proactive-rule setup are Super Agent features without a one-to-one Dots reference screen; their content layouts remain specific to this product.
- The cloud-computer surface keeps Super Agent's microVM provisioning status and launch action. Its work area placement is aligned with Dots, while its in-product illustration and copy are still custom.
- The reference video frame is compressed and does not expose its original viewport/CSS pixel scale, so this baseline uses source CSS measurements plus side-by-side visual inspection; it does not claim a numeric pixel-difference score.
