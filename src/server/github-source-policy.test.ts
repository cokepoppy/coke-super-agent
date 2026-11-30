import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { addressesGitHubAgent, isGitHubActorAllowed, normalizeGitHubSourceInput, normalizeGitHubWebhookEvent, verifyGitHubWebhookSignature } from './github-source-policy.ts';

const basePayload = {
  action: 'opened',
  repository: { full_name: 'cokepoppy/coke-super-agent' },
  sender: { login: 'shangguan' },
  issue: {
    number: 812,
    title: 'Fix project routing',
    body: 'Please fix this. @coke-super-agent-bot',
    html_url: 'https://github.com/cokepoppy/coke-super-agent/issues/812',
  },
};

test('GitHub source defaults to Observe and requires explicit allowlists for Active', () => {
  const source = normalizeGitHubSourceInput({ repository: 'cokepoppy/coke-super-agent', agentLogin: 'coke-super-agent-bot' });
  assert.equal(source.mode, 'observe');
  assert.deepEqual(source.allowedLogins, []);
  assert.throws(() => normalizeGitHubSourceInput({ ...source, mode: 'active' }), /至少配置一个/);
  const active = normalizeGitHubSourceInput({ ...source, mode: 'active', allowedLogins: ['Shangguan', 'shangguan'] });
  assert.deepEqual(active.allowedLogins, ['shangguan']);
});

test('GitHub webhook HMAC is checked against exact raw request bytes', () => {
  const secret = 'local-test-webhook-secret';
  const body = Buffer.from(JSON.stringify(basePayload));
  const signature = 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');
  assert.equal(verifyGitHubWebhookSignature(secret, body, signature), true);
  assert.equal(verifyGitHubWebhookSignature(secret, Buffer.from(body.toString() + ' '), signature), false);
  assert.equal(verifyGitHubWebhookSignature(secret, body, 'sha256=bad'), false);
});

test('GitHub Issue webhook normalization rejects PRs and unsupported actions', () => {
  assert.equal(normalizeGitHubWebhookEvent('issues', basePayload)?.issueNumber, 812);
  assert.equal(normalizeGitHubWebhookEvent('issues', { ...basePayload, action: 'closed' }), null);
  assert.equal(normalizeGitHubWebhookEvent('issues', { ...basePayload, issue: { ...basePayload.issue, pull_request: {} } }), null);
  assert.equal(normalizeGitHubWebhookEvent('pull_request', basePayload), null);
});

test('only allowlisted explicit mentions start work; admitted thread messages remain context only', () => {
  const normalized = normalizeGitHubWebhookEvent('issues', basePayload)!;
  assert.equal(isGitHubActorAllowed(['Shangguan'], normalized.actor), true);
  assert.equal(isGitHubActorAllowed(['other-user'], normalized.actor), false);
  assert.equal(addressesGitHubAgent(normalized.message, 'coke-super-agent-bot'), true);
  assert.equal(addressesGitHubAgent('Please fix this @coke-super-agent-bot2', 'coke-super-agent-bot'), false);
  assert.equal(addressesGitHubAgent('Please fix this', 'coke-super-agent-bot'), false);
});
