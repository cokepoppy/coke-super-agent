import test from 'node:test';
import assert from 'node:assert/strict';
import { routePromptToProject } from './project-routing.ts';
import type { AgentProjectView } from '../shared/projects.ts';

const projects: AgentProjectView[] = [
  { id: 'dots', name: 'Coke Dots', description: '', routingKeywords: ['dots', '云电脑'], repository: null, createdAt: '', updatedAt: '' },
  { id: 'super', name: 'Coke Super Agent', description: '', routingKeywords: ['super agent', '主动 Agent'], repository: null, createdAt: '', updatedAt: '' },
];

test('routes a prompt to one project from its configured name or keyword', () => {
  assert.equal(routePromptToProject('请继续研究 Coke Dots 云电脑记忆', projects).project?.id, 'dots');
  assert.equal(routePromptToProject('检查主动 Agent 的规则', projects).project?.id, 'super');
});

test('does not guess when project intent is missing or ambiguous', () => {
  assert.deepEqual(routePromptToProject('帮我研究一下', projects), { project: null, candidateProjectIds: [], outcome: 'unmatched', method: 'unmatched', confidence: null });
  const decision = routePromptToProject('比较 Coke Dots 和 Coke Super Agent', projects);
  assert.equal(decision.outcome, 'ambiguous');
  assert.equal(decision.method, 'explicit-ambiguous');
  assert.equal(decision.project, null);
  assert.deepEqual(decision.candidateProjectIds, ['dots', 'super']);
});
