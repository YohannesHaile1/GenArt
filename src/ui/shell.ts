import type { ArtistBackend } from "../director/backend";
import { h } from "./dom";
import { mountHelperStatus } from "./helperStatus";
import type { Route } from "./router";

export interface Shell {
  main: HTMLElement;
  setActive(route: Route): void;
  dispose(): void;
}

const NAV: { label: string; href: string; names: Route["name"][] }[] = [
  { label: "Studio", href: "#/studio", names: ["studio"] },
  { label: "Gallery", href: "#/gallery", names: ["gallery", "piece"] },
  { label: "Memory", href: "#/memory", names: ["memory"] },
  { label: "Settings", href: "#/settings", names: ["settings"] },
];

export function mountShell(root: HTMLElement, backend: Pick<ArtistBackend, "health">): Shell {
  const links = NAV.map((n) => h("a", { class: "nav-link", href: n.href }, n.label));
  const statusEl = h("div", { class: "nav-status" });
  const main = h("main", { class: "view" });
  const header = h(
    "header",
    { class: "topbar" },
    h("span", { class: "brand" }, "Pixel Artist"),
    h("nav", { class: "nav", "aria-label": "Primary" }, ...links),
    statusEl,
  );
  root.replaceChildren(header, main);
  const status = mountHelperStatus(statusEl, backend);

  return {
    main,
    setActive(route) {
      NAV.forEach((n, i) => {
        const on = n.names.includes(route.name);
        links[i]?.classList.toggle("active", on);
        if (on) links[i]?.setAttribute("aria-current", "page");
        else links[i]?.removeAttribute("aria-current");
      });
    },
    dispose: () => status.dispose(),
  };
}
