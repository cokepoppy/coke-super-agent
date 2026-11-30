import test from 'node:test';
import assert from 'node:assert/strict';
import type { AgentProjectView } from '../shared/projects.ts';
import { routePromptSemantically } from './semantic-project-routing.ts';

const projects: AgentProjectView[] = [
  { id: 'dots', name: 'Coke Dots', description: '个人助理与云电脑工作区', routingKeywords: ['Dots'], repository: 'cokepoppy/coke-dots', createdAt: '', updatedAt: '' },
  { id: 'super', name: 'Coke Super Agent', description: '主动任务、项目记忆与 Agent 工作流', routingKeywords: ['主动 Agent'], repository: 'cokepoppy/coke-super-agent', createdAt: '', updatedAt: '' },
];

const config = { apiKey: 'test-only-secret', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' };

test('routes a paraphrased task through a validated DeepSeek semantic decision', async () => {
  let requestUrl = '';
  let requestInit: RequestInit | undefined;
  const fetchMock: typeof fetch = async (input, init) => {
    requestUrl = String(input);
    requestInit = init;
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"projectId":"dots","confidence":0.93}' } }] }), { status: 200 });
  };

  const decision = await routePromptSemantically('继续完善个人电脑里的桌面自动化与持久偏好记忆', projects, config, fetchMock);

  assert.equal(requestUrl, 'https://api.deepseek.com/chat/completions');
  assert.equal((requestInit?.headers as Record<string, string>).authorization, 'Bearer test-only-secret');
  const body = JSON.parse(String(requestInit?.body)) as { response_format: { type: string }; thinking: { type: string }; max_tokens: number; messages: Array<{ role: string; content: string }> };
  assert.deepEqual(body.response_format, { type: 'json_object' });
  assert.deepEqual(body.thinking, { type: 'disabled' });
  assert.equal(body.max_tokens, 384);
  assert.equal(body.messages[1]?.role, 'user');
  assert.match(body.messages[1]?.content || '', /桌面自动化/);
  assert.match(body.messages[0]?.content || '', /严格只输出 JSON/);
  assert.equal(decision.outcome, 'matched');
  assert.equal(decision.method, 'deepseek-semantic');
  assert.equal(decision.project?.id, 'dots');
  assert.equal(decision.confidence, 0.93);
  assert.ok((decision.durationMs ?? -1) >= 0);
});

test('keeps low-confidence, unknown-project and malformed model output unassigned', async () => {
  const replies = [
    '{"projectId":"super","confidence":0.51}',
    '{"projectId":"another-tenant-project","confidence":0.99}',
    'not json',
  ];
  for (const content of replies) {
    const fetchMock: typeof fetch = async () => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }), { status: 200 });
    const decision = await routePromptSemantically('研究我之前配置的自动化工作偏好', projects, config, fetchMock);
    assert.equal(decision.project, null);
    assert.equal(decision.outcome, 'unmatched');
    assert.ok(['deepseek-semantic-unmatched', 'deepseek-semantic-fallback'].includes(decision.method));
  }
});

test('reports safe failure categories for truncated, blank and non-text model output', async () => {
  const replies: Array<{ finish_reason: string; message: { content?: unknown } }> = [
    { finish_reason: 'length', message: { content: '{"projectId":"dots"' } },
    { finish_reason: 'tool_calls', message: { content: null } },
    { finish_reason: 'insufficient_system_resource', message: { content: null } },
    { finish_reason: 'stop', message: { content: '   ' } },
    { finish_reason: 'stop', message: { content: null } },
  ];
  const expectedReasons = ['output-truncated', 'unexpected-tool-call', 'inference-resource-exhausted', 'empty-output', 'non-text-output'];
  for (const [index, choice] of replies.entries()) {
    const fetchMock: typeof fetch = async () => new Response(JSON.stringify({ choices: [choice] }), { status: 200 });
    const decision = await routePromptSemantically('研究我之前配置的自动化工作偏好', projects, config, fetchMock);
    assert.equal(decision.project, null);
    assert.equal(decision.outcome, 'unmatched');
    assert.equal(decision.reason, expectedReasons[index]);
  }
});

test('fails closed when DeepSeek routing is unavailable or the project catalog is too large', async () => {
  const fetchMock: typeof fetch = async () => { throw new Error('network unavailable'); };
  const unavailable = await routePromptSemantically('归类这个工作', projects, { ...config, apiKey: '' }, fetchMock);
  assert.equal(unavailable.project, null);
  assert.equal(unavailable.method, 'unmatched');
  assert.equal(unavailable.reason, 'classifier-not-configured');

  const oversized = Array.from({ length: 41 }, (_, index) => ({ ...projects[0]!, id: `p${index}` }));
  const oversizedDecision = await routePromptSemantically('归类这个工作', oversized, config, fetchMock);
  assert.equal(oversizedDecision.project, null);
  assert.equal(oversizedDecision.method, 'deepseek-semantic-fallback');
  assert.equal(oversizedDecision.reason, 'project-limit-exceeded');

  const networkFailure = await routePromptSemantically('归类这个工作', projects, config, fetchMock);
  assert.equal(networkFailure.project, null);
  assert.equal(networkFailure.method, 'deepseek-semantic-fallback');
  assert.equal(networkFailure.reason, 'network-or-timeout');
});
