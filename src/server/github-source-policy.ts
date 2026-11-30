import { createHmac, timingSafeEqual } from 'node:crypto';
import type { CreateGitHubSourceInput, GitHubSourceMode } from '../shared/github.ts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const loginPattern = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const actorPattern = /^[A-Za-z0-9](?:[A-Za-z0-9_.-]{0,90})?(?:\[bot\])?$/;
const repositoryPattern = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,150}$/;
const defaultMandate = '仅处理这条 Issue：检查代码并完成明确要求的修复，在单一分支上运行相关测试并准备可审查的 Pull Request。不得合并、部署、修改仓库权限或扩展到其他 Issue。';

export interface NormalizedGitHubSourceInput {
  projectId: string | null;
  repository: string;
  agentLogin: string;
  allowedLogins: string[];
  mode: GitHubSourceMode;
  mandate: string;
}

export interface GitHubWebhookEvent {
  eventType: 'issues' | 'issue_comment';
  action: 'opened' | 'edited' | 'created';
  repository: string;
  issueNumber: number;
  issueUrl: string;
  issueTitle: string;
  issueBody: string;
  actor: string;
  message: string;
}

export function normalizeGitHubSourceInput(input: CreateGitHubSourceInput, previous?: NormalizedGitHubSourceInput): NormalizedGitHubSourceInput {
  const rawProjectId = input.projectId === undefined ? previous?.projectId || null : input.projectId;
  const projectId = rawProjectId === null || rawProjectId === '' ? null : typeof rawProjectId === 'string' && uuid.test(rawProjectId) ? rawProjectId : undefined;
  const repository = typeof input.repository === 'string' ? input.repository.trim() : previous?.repository || '';
  const agentLogin = typeof input.agentLogin === 'string' ? input.agentLogin.trim() : previous?.agentLogin || '';
  const rawAllowed = input.allowedLogins === undefined ? previous?.allowedLogins || [] : input.allowedLogins;
  const rawMode = input.mode === undefined ? previous?.mode || 'observe' : input.mode;
  const mode = rawMode === 'observe' || rawMode === 'active' ? rawMode : undefined;
  const mandate = typeof input.mandate === 'string' ? input.mandate.trim() : previous?.mandate || defaultMandate;

  if (projectId === undefined) throw new Error('GitHub 来源关联项目无效。');
  if (!repositoryPattern.test(repository)) throw new Error('GitHub 仓库请使用 owner/repository 格式。');
  if (!loginPattern.test(agentLogin)) throw new Error('Agent GitHub 登录名无效。');
  if (!Array.isArray(rawAllowed) || rawAllowed.some(value => typeof value !== 'string')) throw new Error('允许的 GitHub 登录名必须是字符串列表。');
  const allowedLogins = [...new Map(rawAllowed.map(value => value.trim()).filter(Boolean).map(value => [value.toLocaleLowerCase(), value])).values()];
  if (allowedLogins.length > 50 || allowedLogins.some(value => !loginPattern.test(value))) throw new Error('最多允许 50 个有效的 GitHub 登录名。');
  if (mode === undefined) throw new Error('GitHub 来源模式必须是 observe 或 active。');
  if (!mandate || mandate.length > 5_000) throw new Error('GitHub Ticket 授权范围必须为 1 到 5000 个字符。');
  if (mode === 'active' && allowedLogins.length === 0) throw new Error('Active 模式必须至少配置一个允许发起工作的 GitHub 登录名。');
  return { projectId, repository, agentLogin, allowedLogins, mode, mandate };
}

export function verifyGitHubWebhookSignature(secret: string, body: Buffer, signatureHeader: string | string[] | undefined): boolean {
  if (typeof signatureHeader !== 'string' || !/^sha256=[0-9a-f]{64}$/i.test(signatureHeader)) return false;
  const expected = createHmac('sha256', secret).update(body).digest();
  const actual = Buffer.from(signatureHeader.slice('sha256='.length), 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function normalizeGitHubWebhookEvent(eventType: string | undefined, value: unknown): GitHubWebhookEvent | null {
  if (eventType !== 'issues' && eventType !== 'issue_comment') return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('GitHub webhook payload is invalid.');
  const payload = value as Record<string, any>;
  const action = typeof payload.action === 'string' ? payload.action : '';
  const supported = eventType === 'issues' ? action === 'opened' || action === 'edited' : action === 'created';
  if (!supported) return null;
  const issue = payload.issue;
  const repository = payload.repository?.full_name;
  const actor = payload.sender?.login;
  if (issue?.pull_request || !repositoryPattern.test(String(repository || ''))
    || !actorPattern.test(String(actor || '')) || !Number.isSafeInteger(issue?.number) || issue.number < 1) {
    return null;
  }
  const comment = eventType === 'issue_comment' ? payload.comment : null;
  const rawMessage = eventType === 'issue_comment' ? comment?.body : issue?.body;
  const message = typeof rawMessage === 'string' ? rawMessage.slice(0, 8_000) : '';
  const issueBody = typeof issue.body === 'string' ? issue.body.slice(0, 8_000) : '';
  const issueUrl = typeof issue.html_url === 'string' && issue.html_url.startsWith('https://github.com/') ? issue.html_url.slice(0, 2_048) : '';
  const issueTitle = typeof issue.title === 'string' ? issue.title.trim().slice(0, 500) : '';
  if (!issueUrl || !issueTitle) return null;
  return {
    eventType,
    action: action as GitHubWebhookEvent['action'],
    repository: String(repository),
    issueNumber: issue.number,
    issueUrl,
    issueTitle,
    issueBody,
    actor: String(actor),
    message,
  };
}

export function isGitHubActorAllowed(logins: string[], actor: string): boolean {
  return logins.some(login => login.toLocaleLowerCase() === actor.toLocaleLowerCase());
}

export function addressesGitHubAgent(message: string, agentLogin: string): boolean {
  const escaped = agentLogin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9-])@${escaped}(?=$|[^A-Za-z0-9-])`, 'i').test(message);
}

export function defaultGitHubMandate(): string { return defaultMandate; }
