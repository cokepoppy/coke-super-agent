import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('records an owner handoff when Google rejects the automated browser session', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'csa-google-handoff-'));
  const handoffFile = path.join(directory, 'handoff.json');
  process.env.COKE_AGENT_HANDOFF_FILE = handoffFile;
  try {
    const { recordGoogleAutomatedBrowserRefusal } = await import(`./computer-plugin.mjs?test=${Date.now()}`);
    const result = await recordGoogleAutomatedBrowserRefusal({
      url: 'https://accounts.google.com/v3/signin/rejected',
      title: 'Couldn\'t sign you in',
      text: 'This browser or app may not be secure.',
    }, 'inspect');
    assert.equal(result.handoff.status, 'waiting_for_user');
    assert.match(result.handoff.reason, /Agent 已停止浏览器操作与重试/);
    assert.equal((await stat(handoffFile)).mode & 0o777, 0o600);
    const persisted = JSON.parse(await readFile(handoffFile, 'utf8'));
    assert.equal(persisted.reason, result.handoff.reason);
    assert.equal(typeof persisted.requestedAt, 'string');
  } finally {
    delete process.env.COKE_AGENT_HANDOFF_FILE;
    await rm(directory, { recursive: true, force: true });
  }
});

test('leaves normal Google sign-in pages alone', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'csa-google-handoff-clear-'));
  const handoffFile = path.join(directory, 'handoff.json');
  process.env.COKE_AGENT_HANDOFF_FILE = handoffFile;
  try {
    const { recordGoogleAutomatedBrowserRefusal } = await import(`./computer-plugin.mjs?test=${Date.now()}`);
    const page = { url: 'https://accounts.google.com/signin/v2/identifier', title: 'Sign in', text: 'Email or phone' };
    assert.deepEqual(await recordGoogleAutomatedBrowserRefusal(page, 'inspect'), page);
    await assert.rejects(stat(handoffFile), { code: 'ENOENT' });
  } finally {
    delete process.env.COKE_AGENT_HANDOFF_FILE;
    await rm(directory, { recursive: true, force: true });
  }
});
