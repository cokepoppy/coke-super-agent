export interface AgentProjectView {
  id: string;
  name: string;
  description: string;
  routingKeywords: string[];
  repository: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentMemoryView {
  id: string;
  projectId: string | null;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentWorkspaceContext {
  project: Pick<AgentProjectView, 'id' | 'name' | 'description' | 'repository'> | null;
  memories: Array<Pick<AgentMemoryView, 'id' | 'projectId' | 'title' | 'content'>>;
}

export interface CreateAgentProjectInput {
  name?: unknown;
  description?: unknown;
  routingKeywords?: unknown;
  repository?: unknown;
}

export interface CreateAgentMemoryInput {
  projectId?: unknown;
  title?: unknown;
  content?: unknown;
}
