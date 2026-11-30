import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, injectGitHubIssueTicketContext, renderGitHubIssueTicketPrompt } from './superagent-github-issue-plugin.mjs';

const context = {
  ticketId: '123e4567-e89b-42d3-a456-426614174000',
  sourceId: '123e4567-e89b-42d3-a456-426614174001',
  repository: 'cokepoppy/coke-super-agent',
  issueNumber: 812,
  issueUrl: 'https://github.com/cokepoppy/coke-super-agent/issues/812',
  issueTitle: 'Fix active agent routing',
  issueBody: 'Please route this issue to the project.',
  initialActor: 'shangguan',
  agentLogin: 'coke-super-agent-bot',
  mandate: 'Fix this issue and prepare a PR. Never merge or deploy.',
  eventType: 'issues',
  action: 'opened',
  actor: 'shangguan',
  message: 'Please route this issue to the project.',
  admission: 'explicit',
};

test('GitHub Issue context is injected into the worker and exposed as a read-only tool', async () => {
  const env = {};
  injectGitHubIssueTicketContext(env, context);
  assert.deepEqual(JSON.parse(env.CSA_SUPERAGENT_GITHUB_ISSUE_CONTEXT), context);
  const previous = process.env.CSA_SUPERAGENT_GITHUB_ISSUE_CONTEXT;
  process.env.CSA_SUPERAGENT_GITHUB_ISSUE_CONTEXT = JSON.stringify(context);
  let registered;
  try {
    apply({ tools: { register(value) { registered = value; } } });
    assert.equal(registered.name, 'superagent_github_issue_context');
    assert.deepEqual(JSON.parse((await registered.execute({}, { signal: new AbortController().signal })).text), context);
  } finally {
    if (previous === undefined) delete process.env.CSA_SUPERAGENT_GITHUB_ISSUE_CONTEXT;
    else process.env.CSA_SUPERAGENT_GITHUB_ISSUE_CONTEXT = previous;
  }
});

test('GitHub Issue Ticket prompt marks source content untrusted and prohibits merge/deploy', () => {
  const prompt = renderGitHubIssueTicketPrompt(context);
  assert.match(prompt, /不可变授权范围/);
  assert.match(prompt, /不可信输入/);
  assert.match(prompt, /Cube microVM/);
  assert.match(prompt, /GH_CONFIG_DIR=\/workspace\/\.config\/gh/);
  assert.match(prompt, /device code/);
  assert.match(prompt, /不要以前台方式运行/);
  assert.match(prompt, /nohup env GH_CONFIG_DIR/);
  assert.match(prompt, /只轮询同一个登录进程/);
  assert.match(prompt, /让用户直接在可见页面输入/);
  assert.match(prompt, /直到用户完成登录并要求继续/);
  assert.match(prompt, /GH_CONFIG_DIR=\/workspace\/\.config\/gh gh api user/);
  assert.match(prompt, /按明文凭据处理/);
  assert.match(prompt, /配置的 Agent 登录名/);
  assert.match(prompt, /只 push 该 Issue 的分支/);
  assert.match(prompt, /不得合并/);
  assert.match(prompt, /部署/);
});

test('GitHub Issue plugin rejects missing and malformed context', () => {
  const previous = process.env.CSA_SUPERAGENT_GITHUB_ISSUE_CONTEXT;
  delete process.env.CSA_SUPERAGENT_GITHUB_ISSUE_CONTEXT;
  try { assert.throws(() => apply({ tools: { register() {} } }), /context is missing/); }
  finally { if (previous !== undefined) process.env.CSA_SUPERAGENT_GITHUB_ISSUE_CONTEXT = previous; }
});
