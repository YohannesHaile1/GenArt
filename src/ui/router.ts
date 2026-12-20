export type Route =
  | { name: "studio"; rerun?: string }
  | { name: "gallery" }
  | { name: "piece"; id: string }
  | { name: "memory" }
  | { name: "settings" };

export function parseRoute(hash: string): Route {
  try { return parseRouteUnsafe(hash); } catch { return { name: "studio" }; }
}

function parseRouteUnsafe(hash: string): Route {
  const raw = hash.replace(/^#\/?/, "");
  const [path = "", query = ""] = raw.split("?");
  const parts = path.split("/").filter(Boolean);
  switch (parts[0]) {
    case "gallery": return { name: "gallery" };
    case "memory": return { name: "memory" };
    case "settings": return { name: "settings" };
    case "piece": {
      const id = parts[1];
      return id ? { name: "piece", id: decodeURIComponent(id) } : { name: "studio" };
    }
    case "studio": {
      const m = /(?:^|&)rerun=([^&]*)/.exec(query);
      const rerun = m?.[1] ? decodeURIComponent(m[1]) : null;
      return rerun ? { name: "studio", rerun } : { name: "studio" };
    }
    default: return { name: "studio" };
  }
}

export function routeToHash(r: Route): string {
  switch (r.name) {
    case "studio": return r.rerun ? `#/studio?rerun=${encodeURIComponent(r.rerun)}` : "#/studio";
    case "piece": return `#/piece/${encodeURIComponent(r.id)}`;
    default: return `#/${r.name}`;
  }
}

/** Calls onRoute immediately and on every hash change. Returns a disposer. */
export function startRouter(onRoute: (r: Route) => void): () => void {
  const handler = (): void => onRoute(parseRoute(window.location.hash));
  window.addEventListener("hashchange", handler);
  handler();
  return () => window.removeEventListener("hashchange", handler);
}

export function go(r: Route): void {
  window.location.hash = routeToHash(r);
}
