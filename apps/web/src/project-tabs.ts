// One tab row on every project page (step 14, change 7; the prototype's project nav): Conversations ·
// Work · Made of · Show. The tab on screen is marked; each is a plain link, so Back goes to the
// tab before. Used in the shell's header row (nav.ts) and in the project chat's own head.
import { h } from "./work-parts.ts";

export type ProjectTab = "chat" | "work" | "madeof" | "show";

export const PROJECT_TABS: { id: ProjectTab; label: string; href: (id: string) => string }[] = [
  { id: "chat", label: "Conversations", href: (id) => `/conversations.html?id=${encodeURIComponent(id)}` },
  { id: "work", label: "Work", href: (id) => `/work.html?project=${encodeURIComponent(id)}` },
  { id: "madeof", label: "Made of", href: (id) => `/project.html?id=${encodeURIComponent(id)}` },
  { id: "show", label: "Show", href: (id) => `/show.html?id=${encodeURIComponent(id)}` },
];

export function projectTabs(projectId: string, current: ProjectTab, projectName: string): HTMLElement {
  const nav = h(
    "nav",
    "ptabs",
    PROJECT_TABS.map((t) => {
      const a = h("a", "ptabs__tab", [t.label]);
      a.href = t.href(projectId);
      if (t.id === current) a.setAttribute("aria-current", "page");
      return a;
    }),
  );
  // "<name> project": the default project is named Weemuu, like the sidebar's own nav, and two
  // landmarks may not share a name.
  nav.setAttribute("aria-label", `${projectName} project`);
  return nav;
}
