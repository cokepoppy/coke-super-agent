export type GitHubSourceMode = 'observe' | 'active';
export type GitHubDeliveryAdmission = 'explicit' | 'context' | 'ignored';

export interface GitHubSourceView {
  id: string;
  projectId: string | null;
  repository: string;
  agentLogin: string;
  allowedLogins: string[];
  mode: GitHubSourceMode;
  mandate: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GitHubDeliveryView {
  id: string;
  sourceId: string;
  repository: string;
  eventType: string;
  action: string;
  actor: string;
  issueNumber: number | null;
  issueUrl: string | null;
  issueTitle: string | null;
  admission: GitHubDeliveryAdmission;
  outcome: string;
  runId: string | null;
  createdAt: string;
}

export interface GitHubIssueTicketContext {
  ticketId: string;
  sourceId: string;
  repository: string;
  issueNumber: number;
  issueUrl: string;
  issueTitle: string;
  issueBody: string;
  initialActor: string;
  agentLogin: string;
  mandate: string;
  eventType: 'issues' | 'issue_comment';
  action: string;
  actor: string;
  message: string;
  admission: 'explicit' | 'context';
}

export interface CreateGitHubSourceInput {
  projectId?: unknown;
  repository?: unknown;
  agentLogin?: unknown;
  allowedLogins?: unknown;
  mode?: unknown;
  mandate?: unknown;
}
