import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveDockerDesktopProxy } from './docker-desktop-proxy.ts';

test('Docker desktop uses the existing Mac host bridge by default only on macOS', () => {
  assert.equal(resolveDockerDesktopProxy(undefined, 'darwin'), 'http://host.docker.internal:17891');
  assert.equal(resolveDockerDesktopProxy(undefined, 'linux'), '');
  assert.equal(resolveDockerDesktopProxy('', 'linux'), '');
});

test('Docker desktop accepts explicit proxy URLs and generates one Chrome argument', () => {
  assert.equal(resolveDockerDesktopProxy(' http://proxy.example:8080/ ', 'linux'), 'http://proxy.example:8080');
  assert.equal(resolveDockerDesktopProxy('socks5h://127.0.0.1:1080', 'linux'), 'socks5h://127.0.0.1:1080');
});

test('Docker desktop rejects malformed, credential-bearing and path-based proxy URLs', () => {
  for (const value of ['proxy:8080', 'ftp://proxy.example:21', 'http://user:pass@proxy.example:8080', 'http://proxy.example:8080/gateway']) {
    assert.throws(() => resolveDockerDesktopProxy(value, 'linux'), /CSA_DOCKER_DESKTOP_PROXY_SERVER/);
  }
});
