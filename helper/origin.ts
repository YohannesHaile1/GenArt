export function isAllowedRequest(h: { origin?: string; host?: string }, port: number): boolean {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (h.origin) return hosts.some((x) => h.origin === `http://${x}`);
  if (h.origin === undefined && h.host) return hosts.includes(h.host);
  return false;
}
