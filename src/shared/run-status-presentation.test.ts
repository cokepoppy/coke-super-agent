import test from 'node:test';
import assert from 'node:assert/strict';
import { getRunStatusPresentation } from './run-status-presentation.ts';
import type { RunDetail } from './types.ts';

function detailWithHandoff(message: string): RunDetail {
  return {
    id: 'run-1', threadId: 'thread-1', projectId: null, projectName: null,
    title: 'Check Gmail', prompt: 'Read my latest emails', status: 'waiting_for_user',
    createdAt: '2026-11-30T00:00:00.000Z', updatedAt: '2026-11-30T00:01:00.000Z',
    events: [{ id: 1, sequence: 1, type: 'waiting_for_user', payload: { message }, createdAt: '2026-11-30T00:01:00.000Z' }],
  };
}

test('Google automated-browser refusal is shown as a prominent stop, not a login instruction', () => {
  const state = getRunStatusPresentation('waiting_for_user', detailWithHandoff('Google 拒绝了当前自动化控制的 Chrome 登录会话。Agent 已停止浏览器操作与重试。'));
  assert.equal(state.tone, 'danger');
  assert.match(state.message, /不要在这个 Chrome 会话输入密码或验证码/);
  assert.match(state.message, /已停止/);
});

test('ordinary sign-in handoff shows its specific reason and requests owner control', () => {
  const reason = 'This site needs the owner to sign in.';
  assert.deepEqual(getRunStatusPresentation('waiting_for_user', detailWithHandoff(reason)), { message: reason, tone: 'warning' });
});

test('a waiting state without loaded events does not tell the owner to use an unsafe browser', () => {
  const state = getRunStatusPresentation('waiting_for_user', null);
  assert.equal(state.tone, 'warning');
  assert.match(state.message, /不要在该会话输入密码或验证码/);
});

test('other run statuses retain their normal progress guidance', () => {
  assert.deepEqual(getRunStatusPresentation('working', null), {
    message: '租户 Docker DSH Worker 正在通过 Cube microVM 访问隔离工作区。', tone: 'info',
  });
});
