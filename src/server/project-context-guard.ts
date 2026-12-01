const PROJECT_CONTEXT = /(?:项目|project|工作区|workspace).{0,32}(?:记忆|memory|偏好|preference|背景|context|笔记|notes)|(?:记忆|memory|偏好|preference|背景|context|笔记|notes).{0,32}(?:项目|project|工作区|workspace)/iu;
const RETRIEVAL_ACTION = /(?:读取|查看|查找|检索|恢复|回顾|总结|概括|read|review|retrieve|recall|resume|summari[sz]e|look\s+up|find)/iu;
const NEGATED_RETRIEVAL = /(?:不要|请勿|不需要|无需|禁止|don't|do\s+not|never).{0,18}(?:读取|查看|查找|检索|恢复|回顾|总结|概括|read|review|retrieve|recall|resume|summari[sz]e|look\s+up|find)/iu;
const NEGATED_PROJECT_CONTEXT = /(?:不要|请勿|不需要|无需|禁止|don't|do\s+not|never)[^。.!?;；\n]{0,64}(?:superagent_project_context|project[\s_-]+context|项目[^。.!?;；\n]{0,8}(?:记忆|背景|偏好|笔记)|(?:记忆|背景|偏好|笔记)[^。.!?;；\n]{0,8}项目)/iu;

/** True only when the user explicitly asks to retrieve project-scoped saved context. */
export function requiresProjectContext(prompt: string): boolean {
  return PROJECT_CONTEXT.test(prompt)
    && RETRIEVAL_ACTION.test(prompt)
    && !NEGATED_RETRIEVAL.test(prompt)
    && !NEGATED_PROJECT_CONTEXT.test(prompt);
}

export function missingProjectContextReply(): string {
  return '我无法唯一确定你指的是哪个项目，因此没有读取任何项目专属记忆，也没有启动桌面、浏览器或终端工具。请提供项目名称或该项目的路由关键词后重试。';
}
