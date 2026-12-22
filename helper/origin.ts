export function isAllowedRequest(h: { origin?: string; host?: string }, port: number): boolean {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (h.origin) return hosts.some((x) => h.origin === `http://${x}`);
  if (h.origin === undefined && h.host) return hosts.includes(h.host);
  return false;
}

/** True for a loopback peer: 127.0.0.0/8 (plain or IPv4-mapped IPv6) or ::1. */
export function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  if (addr === "::1") return true;
  const v4 = addr.startsWith("::ffff:") ? addr.slice(7) : addr;
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v4);
}
