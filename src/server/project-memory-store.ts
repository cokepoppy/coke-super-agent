import { randomUUID } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { AgentMemoryView, AgentProjectView, AgentWorkspaceContext, CreateAgentMemoryInput, CreateAgentProjectInput } from '../shared/projects.ts';
import { pool } from './db.ts';
import { config } from './config.ts';
import { routePromptToProject, type ProjectRouteDecision } from './project-routing.ts';
import { routePromptSemantically } from './semantic-project-routing.ts';

interface ProjectRow extends RowDataPacket {
  id: string;
  name: string;
  description: string;
  routing_keywords: string[] | string;
  repository: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface MemoryRow extends RowDataPacket {
  id: string;
  project_id: string | null;
  title: string;
  content: string;
  created_at: Date | string;
  updated_at: Date | string;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function iso(value: Date | string): string { return new Date(value).toISOString(); }

function parseKeywords(value: ProjectRow['routing_keywords']): string[] {
  if (Array.isArray(value)) return value.filter(item => typeof item === 'string');
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter(item => typeof item === 'string') : [];
  } catch { return []; }
}

function toProject(row: ProjectRow): AgentProjectView {
  return { id: row.id, name: row.name, description: row.description, routingKeywords: parseKeywords(row.routing_keywords), repository: row.repository, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at) };
}

function toMemory(row: MemoryRow): AgentMemoryView {
  return { id: row.id, projectId: row.project_id, title: row.title, content: row.content, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at) };
}

function normalizedProjectInput(input: CreateAgentProjectInput, previous?: Pick<AgentProjectView, 'name' | 'description' | 'routingKeywords' | 'repository'>) {
  const name = typeof input.name === 'string' ? input.name.trim() : previous?.name || '';
  const description = typeof input.description === 'string' ? input.description.trim() : previous?.description || '';
  const rawKeywords = input.routingKeywords === undefined ? previous?.routingKeywords || [] : input.routingKeywords;
  if (!Array.isArray(rawKeywords) || rawKeywords.some(item => typeof item !== 'string')) throw new Error('项目关键词必须是字符串列表。');
  const routingKeywords = [...new Set(rawKeywords.map(item => item.trim()).filter(Boolean))];
  const rawRepository = input.repository === undefined ? previous?.repository || null : input.repository;
  const repository = typeof rawRepository === 'string' ? rawRepository.trim() || null : rawRepository === null ? null : undefined;
  if (!name || name.length > 120) throw new Error('项目名称必须为 1 到 120 个字符。');
  if (description.length > 2_000) throw new Error('项目说明不能超过 2000 个字符。');
  if (routingKeywords.length > 20 || routingKeywords.some(item => item.length > 80)) throw new Error('项目关键词最多 20 个，每个不超过 80 个字符。');
  if (repository === undefined || (repository !== null && !/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,150}$/.test(repository))) {
    throw new Error('GitHub 仓库请使用 owner/repository 格式。');
  }
  return { name, description, routingKeywords, repository };
}

function normalizedMemoryInput(input: CreateAgentMemoryInput, previous?: Pick<AgentMemoryView, 'projectId' | 'title' | 'content'>) {
  const projectId = input.projectId === undefined ? previous?.projectId ?? null : input.projectId;
  const title = typeof input.title === 'string' ? input.title.trim() : previous?.title || '';
  const content = typeof input.content === 'string' ? input.content.trim() : previous?.content || '';
  if (projectId !== null && (typeof projectId !== 'string' || !uuid.test(projectId))) throw new Error('记忆所属项目无效。');
  if (!title || title.length > 160) throw new Error('记忆标题必须为 1 到 160 个字符。');
  if (!content || content.length > 5_000) throw new Error('记忆内容必须为 1 到 5000 个字符。');
  return { projectId, title, content };
}

function projectWriteError(error: unknown): never {
  if (error && typeof error === 'object' && 'code' in error && (error as { code?: unknown }).code === 'ER_DUP_ENTRY') {
    throw new Error('同一租户下已存在同名项目。');
  }
  throw error;
}

async function getProjectRow(tenantId: string, projectId: string, executor: Pick<PoolConnection, 'execute'> = pool): Promise<ProjectRow | null> {
  const [rows] = await executor.execute<ProjectRow[]>(
    'SELECT id, name, description, routing_keywords, repository, created_at, updated_at FROM agent_projects WHERE id = ? AND tenant_id = ? LIMIT 1',
    [projectId, tenantId],
  );
  return rows[0] || null;
}

async function getMemoryRow(tenantId: string, memoryId: string, executor: Pick<PoolConnection, 'execute'> = pool): Promise<MemoryRow | null> {
  const [rows] = await executor.execute<MemoryRow[]>(
    'SELECT id, project_id, title, content, created_at, updated_at FROM agent_memories WHERE id = ? AND tenant_id = ? LIMIT 1',
    [memoryId, tenantId],
  );
  return rows[0] || null;
}

export async function listAgentProjects(tenantId: string): Promise<AgentProjectView[]> {
  const [rows] = await pool.execute<ProjectRow[]>(
    'SELECT id, name, description, routing_keywords, repository, created_at, updated_at FROM agent_projects WHERE tenant_id = ? ORDER BY name ASC',
    [tenantId],
  );
  return rows.map(toProject);
}

export async function saveAgentProject(tenantId: string, input: CreateAgentProjectInput, projectId?: string): Promise<AgentProjectView> {
  const current = projectId ? await getProjectRow(tenantId, projectId) : null;
  if (projectId && !current) throw new Error('项目不存在。');
  const previous = current ? toProject(current) : undefined;
  const normalized = normalizedProjectInput(input, previous);
  if (projectId) {
    try {
      await pool.execute(
        'UPDATE agent_projects SET name = ?, description = ?, routing_keywords = ?, repository = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ? AND tenant_id = ?',
        [normalized.name, normalized.description, JSON.stringify(normalized.routingKeywords), normalized.repository, projectId, tenantId],
      );
    } catch (error) { projectWriteError(error); }
    const row = await getProjectRow(tenantId, projectId);
    if (!row) throw new Error('项目更新后无法读取。');
    return toProject(row);
  }
  const id = randomUUID();
  try {
    await pool.execute(
      'INSERT INTO agent_projects (id, tenant_id, name, description, routing_keywords, repository) VALUES (?, ?, ?, ?, ?, ?)',
      [id, tenantId, normalized.name, normalized.description, JSON.stringify(normalized.routingKeywords), normalized.repository],
    );
  } catch (error) { projectWriteError(error); }
  const row = await getProjectRow(tenantId, id);
  if (!row) throw new Error('新项目无法读取。');
  return toProject(row);
}

export async function deleteAgentProject(tenantId: string, projectId: string): Promise<boolean> {
  const connection = await pool.getConnection();
  let committed = false;
  try {
    await connection.beginTransaction();
    const row = await getProjectRow(tenantId, projectId, connection);
    if (!row) { await connection.rollback(); committed = true; return false; }
    await connection.execute('UPDATE runs SET project_id = NULL WHERE tenant_id = ? AND project_id = ?', [tenantId, projectId]);
    await connection.execute('UPDATE github_sources SET project_id = NULL WHERE tenant_id = ? AND project_id = ?', [tenantId, projectId]);
    await connection.execute('UPDATE github_issue_threads SET project_id = NULL WHERE tenant_id = ? AND project_id = ?', [tenantId, projectId]);
    await connection.execute('DELETE FROM agent_projects WHERE id = ? AND tenant_id = ?', [projectId, tenantId]);
    await connection.commit();
    committed = true;
    return true;
  } catch (error) {
    if (!committed) await connection.rollback();
    throw error;
  } finally { connection.release(); }
}

export async function listAgentMemories(tenantId: string): Promise<AgentMemoryView[]> {
  const [rows] = await pool.execute<MemoryRow[]>(
    'SELECT id, project_id, title, content, created_at, updated_at FROM agent_memories WHERE tenant_id = ? ORDER BY updated_at DESC, created_at DESC',
    [tenantId],
  );
  return rows.map(toMemory);
}

export async function saveAgentMemory(tenantId: string, input: CreateAgentMemoryInput, memoryId?: string): Promise<AgentMemoryView> {
  const current = memoryId ? await getMemoryRow(tenantId, memoryId) : null;
  if (memoryId && !current) throw new Error('记忆不存在。');
  const previous = current ? toMemory(current) : undefined;
  const normalized = normalizedMemoryInput(input, previous);
  if (normalized.projectId && !await getProjectRow(tenantId, normalized.projectId)) throw new Error('记忆所属项目不存在。');
  if (memoryId) {
    await pool.execute(
      'UPDATE agent_memories SET project_id = ?, title = ?, content = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ? AND tenant_id = ?',
      [normalized.projectId, normalized.title, normalized.content, memoryId, tenantId],
    );
    const row = await getMemoryRow(tenantId, memoryId);
    if (!row) throw new Error('记忆更新后无法读取。');
    return toMemory(row);
  }
  const id = randomUUID();
  await pool.execute('INSERT INTO agent_memories (id, tenant_id, project_id, title, content) VALUES (?, ?, ?, ?, ?)', [id, tenantId, normalized.projectId, normalized.title, normalized.content]);
  const row = await getMemoryRow(tenantId, id);
  if (!row) throw new Error('新记忆无法读取。');
  return toMemory(row);
}

export async function deleteAgentMemory(tenantId: string, memoryId: string): Promise<boolean> {
  const [result] = await pool.execute('DELETE FROM agent_memories WHERE id = ? AND tenant_id = ?', [memoryId, tenantId]);
  return Number((result as { affectedRows?: number }).affectedRows || 0) === 1;
}

export async function resolveProjectIntent(tenantId: string, prompt: string): Promise<ProjectRouteDecision> {
  const projects = await listAgentProjects(tenantId);
  const explicit = routePromptToProject(prompt, projects);
  if (explicit.outcome !== 'unmatched') return explicit;
  return routePromptSemantically(prompt, projects, {
    apiKey: config.agent.apiKey,
    baseUrl: config.agent.piBaseUrl,
    model: config.agent.model,
  });
}

export async function getAgentWorkspaceContext(tenantId: string, runId: string): Promise<AgentWorkspaceContext | null> {
  const [runRows] = await pool.execute<RowDataPacket[]>(
    `SELECT p.id, p.name, p.description, p.repository
       FROM runs r LEFT JOIN agent_projects p ON p.id = r.project_id AND p.tenant_id = r.tenant_id
      WHERE r.id = ? AND r.tenant_id = ? LIMIT 1`,
    [runId, tenantId],
  );
  if (!runRows.length) return null;
  const row = runRows[0] as { id: string | null; name: string | null; description: string | null; repository: string | null };
  const project = row.id ? { id: row.id, name: row.name || '', description: row.description || '', repository: row.repository } : null;
  const [memoryRows] = await pool.execute<MemoryRow[]>(
    `SELECT id, project_id, title, content, created_at, updated_at
       FROM agent_memories
      WHERE tenant_id = ? AND (project_id IS NULL OR project_id = ?)
      ORDER BY (project_id IS NULL) ASC, updated_at DESC LIMIT 20`,
    [tenantId, project?.id || null],
  );
  let remainingChars = 8_000;
  const memories: AgentWorkspaceContext['memories'] = [];
  for (const memory of memoryRows) {
    if (remainingChars <= 0) break;
    const content = memory.content.slice(0, Math.min(2_000, remainingChars));
    memories.push({ id: memory.id, projectId: memory.project_id, title: memory.title, content });
    remainingChars -= content.length + memory.title.length;
  }
  return { project, memories };
}
