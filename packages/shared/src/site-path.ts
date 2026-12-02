// One rule for "a path on this site", shared by crew-server (the sign-in route's `next`) and the
// web app (?next=, back links, links in task updates), so the two can never drift apart.
//
// A path is kept only when it is a path on this site both before AND after the browser
// normalises it. Checking only the raw string is not enough: "/.//evil.example" has no leading
// "//", but the URL parser turns it into "//evil.example", which location.assign() follows to
// another site. The same goes for "/x/..//evil", "/%2e%2e//evil" and "/%2e//evil".

const BASE = "https://weemuu.invalid";

/** Whether a string, as it stands, looks like a path on this site. */
function plainPath(s: string, max: number): boolean {
  if (s.length === 0 || s.length > max) return false;
  if (!s.startsWith("/") || s.startsWith("//")) return false;
  // A backslash counts as "/" to the URL parser ("/\evil" is "//evil"); whitespace and control
  // characters are dropped by it ("/\t/evil" is "//evil"). None belongs in our paths.
  for (const c of s) {
    const n = c.charCodeAt(0);
    if (c === "\\" || n <= 0x20 || n === 0x7f || /\s/.test(c)) return false;
  }
  return true;
}

/**
 * The path itself (normalised: "/a/../b" is "/b"), when `raw` is a path on this site; else null.
 * At most `max` characters (300 for a ?next=).
 */
export function sitePath(raw: unknown, max = 300): string | null {
  if (typeof raw !== "string" || !plainPath(raw, max)) return null;
  let u: URL;
  try {
    u = new URL(raw, BASE);
  } catch {
    return null;
  }
  if (u.origin !== BASE) return null;
  const out = `${u.pathname}${u.search}${u.hash}`;
  // The normalised path must pass the same check, and normalising it again must not change it,
  // so what the browser finally follows is exactly what was checked.
  if (!plainPath(out, max)) return null;
  try {
    const again = new URL(out, BASE);
    if (again.origin !== BASE || `${again.pathname}${again.search}${again.hash}` !== out) return null;
  } catch {
    return null;
  }
  return out;
}
