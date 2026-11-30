import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const builderUrl = new URL('../prepare-dsh-runtime-linux-arm64.sh', import.meta.url);

test('remote terminal plugin changes invalidate the DSH runtime key', async () => {
  const builder = await readFile(builderUrl, 'utf8');
  const runtimeKeyLine = builder.split('\n').find(line => line.startsWith('runtime_key='));

  assert.ok(runtimeKeyLine, 'runtime key calculation should be explicit in the builder');
  assert.match(runtimeKeyLine, /\$repo_root\/scripts\/cube\/dsh-runtime\/remote-terminal-plugin\.mjs/);
});
