const supportedProtocols = new Set(['http:', 'https:', 'socks5:', 'socks5h:']);

export function resolveDockerDesktopProxy(value: string | undefined, platform = process.platform): string {
  const configured = value?.trim();
  const candidate = configured || (platform === 'darwin' ? 'http://host.docker.internal:17891' : '');
  if (!candidate) return '';

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new Error('CSA_DOCKER_DESKTOP_PROXY_SERVER must be an absolute proxy URL.');
  }
  if (!supportedProtocols.has(url.protocol) || !url.hostname || url.username || url.password
    || (url.pathname !== '/' && url.pathname !== '') || url.search || url.hash) {
    throw new Error('CSA_DOCKER_DESKTOP_PROXY_SERVER must use http, https, socks5 or socks5h without credentials or a URL path.');
  }
  return `${url.protocol}//${url.host}`;
}
