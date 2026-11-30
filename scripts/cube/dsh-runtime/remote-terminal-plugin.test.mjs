import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { apply } from './remote-terminal-plugin.mjs';

test('raises short model-selected terminal deadlines to the streaming-safe minimum', async () => {
  const previousUrl = process.env.COKE_CUBE_TERMINAL_BRIDGE_URL;
  const previousToken = process.env.COKE_CUBE_TERMINAL_BRIDGE_TOKEN;
  const previousFetch = globalThis.fetch;
  process.env.COKE_CUBE_TERMINAL_BRIDGE_URL = 'http://host.docker.internal:8080/api/internal/agent/terminal';
  process.env.COKE_CUBE_TERMINAL_BRIDGE_TOKEN = 'test-bridge-token-0123456789-abcdefghijklmnopqrstuvwxyz';

  let registered;
  let requestBody;
  const context = { tools: { register(tool) { registered = tool; } } };
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return new Response(JSON.stringify({ exitCode: 0, durationMs: 25, stdout: 'ok\n', stderr: '', outputTruncated: false }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  try {
    apply(context);
    assert.equal(registered.parameters.properties.timeoutMs.minimum, 60_000);
    const result = await registered.execute(
      { command: 'printf ok', cwd: '/workspace/tasks/run', timeoutMs: 10_000 },
      { signal: new AbortController().signal },
    );
    assert.equal(requestBody.timeoutMs, 60_000);
    assert.match(result.text, /"executionLocation":"tenant-cube-microvm"/);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.COKE_CUBE_TERMINAL_BRIDGE_URL;
    else process.env.COKE_CUBE_TERMINAL_BRIDGE_URL = previousUrl;
    if (previousToken === undefined) delete process.env.COKE_CUBE_TERMINAL_BRIDGE_TOKEN;
    else process.env.COKE_CUBE_TERMINAL_BRIDGE_TOKEN = previousToken;
  }
});

test('blocks Cube terminal commands while owner control handoff is pending', async () => {
  const previousUrl = process.env.COKE_CUBE_TERMINAL_BRIDGE_URL;
  const previousToken = process.env.COKE_CUBE_TERMINAL_BRIDGE_TOKEN;
  const previousHandoffFile = process.env.COKE_AGENT_HANDOFF_FILE;
  const previousFetch = globalThis.fetch;
  const directory = await mkdtemp(path.join(os.tmpdir(), 'csa-terminal-handoff-'));
  const handoffFile = path.join(directory, 'handoff.json');
  await writeFile(handoffFile, JSON.stringify({ reason: 'Sign in through the browser.' }), { mode: 0o600 });
  process.env.COKE_CUBE_TERMINAL_BRIDGE_URL = 'http://host.docker.internal:8080/api/internal/agent/terminal';
  process.env.COKE_CUBE_TERMINAL_BRIDGE_TOKEN = 'test-bridge-token-0123456789-abcdefghijklmnopqrstuvwxyz';
  process.env.COKE_AGENT_HANDOFF_FILE = handoffFile;
  let fetchCalls = 0;
  globalThis.fetch = async () => { fetchCalls += 1; throw new Error('unexpected terminal bridge call'); };

  let registered;
  try {
    apply({ tools: { register(tool) { registered = tool; } } });
    await assert.rejects(
      registered.execute({ command: 'touch /workspace/should-not-run' }, { signal: new AbortController().signal }),
      /owner must complete the requested sign-in or verification/,
    );
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.COKE_CUBE_TERMINAL_BRIDGE_URL;
    else process.env.COKE_CUBE_TERMINAL_BRIDGE_URL = previousUrl;
    if (previousToken === undefined) delete process.env.COKE_CUBE_TERMINAL_BRIDGE_TOKEN;
    else process.env.COKE_CUBE_TERMINAL_BRIDGE_TOKEN = previousToken;
    if (previousHandoffFile === undefined) delete process.env.COKE_AGENT_HANDOFF_FILE;
    else process.env.COKE_AGENT_HANDOFF_FILE = previousHandoffFile;
    await rm(directory, { recursive: true, force: true });
  }
});
