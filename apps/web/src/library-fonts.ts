// A design library's own fonts, so a type or wordmark preview shows the repo's real face, and
// says so plainly when it can't. Three ways, in order:
// - a font file the repo ships: Weemuu kept it with the item (spaces/design-read.ts) and serves
//   it from its own origin (GET /api/design-items/:id/picture), loaded here with FontFace;
// - a Google Fonts family the repo links: the library page (and only it: crew-server's web.ts
//   widens that page's CSP to fonts.googleapis.com and fonts.gstatic.com) loads the same family
//   and axes the site does. Google then sees this browser's address and the family, as it does
//   for every visitor of the site itself; the page sends no referrer;
// - else, or when either fails: the stand-in, with a line that says the font isn't here.
import { h } from "./work-parts.ts";

/** A Google Fonts family and its axes as the reader keeps it ("Fraunces:ital,opsz,wght@0,9..144,300"). */
const GOOGLE_SPEC = /^[A-Za-z0-9 ]{1,60}(:[A-Za-z,]{1,40}@[0-9.,;]{1,300})?$/;
/** A family name as CSS may quote it. */
export const cleanFamily = (font: string | null): string | null => font?.replace(/[^A-Za-z0-9 -]/g, "").trim() || null;

export function googleHref(spec: string): string | null {
  return GOOGLE_SPEC.test(spec) ? `https://fonts.googleapis.com/css2?family=${spec.replace(/ /g, "+")}&display=swap` : null;
}

const sheets = new Map<string, Promise<boolean>>();
function googleSheet(href: string): Promise<boolean> {
  let p = sheets.get(href);
  if (!p) {
    p = new Promise<boolean>((resolve) => {
      const l = document.createElement("link");
      l.rel = "stylesheet";
      l.href = href;
      l.referrerPolicy = "no-referrer";
      l.addEventListener("load", () => resolve(true));
      l.addEventListener("error", () => resolve(false));
      document.head.append(l);
    });
    sheets.set(href, p);
  }
  return p;
}

const files = new Map<string, Promise<string | null>>();
/** The repo's own font file, served by Weemuu, under a name of its own so it can't clash. */
function fileFace(href: string, weight: string | null): Promise<string | null> {
  let p = files.get(href);
  if (!p) {
    const name = `lib-${files.size + 1}`;
    p = new FontFace(name, `url("${href}")`, weight ? { weight } : {})
      .load()
      .then((f) => {
        document.fonts.add(f);
        return name;
      })
      .catch(() => null);
    files.set(href, p);
  }
  return p;
}

/** Whether this browser draws the family itself rather than a fallback, by measuring. */
export function drawsIn(family: string): boolean {
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return true;
  const text = "mmmmmmmmmlli WQ 0123";
  return ["monospace", "serif"].some((fb) => {
    c.font = `40px ${fb}`;
    const base = c.measureText(text).width;
    c.font = `40px "${family}", ${fb}`;
    return c.measureText(text).width !== base;
  });
}

export type FontAsk = { family: string; google?: string | null; fileHref?: string | null; weight?: string | null; italic?: boolean };

/**
 * Sets `el` in the library's font, as soon as it is here; until then, and if it never comes, the
 * stand-in, with `note` telling which. Returns at once.
 */
export function wearFont(el: HTMLElement, note: HTMLElement, ask: FontAsk): void {
  const fam = cleanFamily(ask.family);
  if (!fam) return;
  el.style.fontFamily = `"${fam}", var(--font-sans)`;
  const say = (text: string | null) => {
    note.textContent = text ?? "";
    note.hidden = !text;
  };
  say(null);
  const style = `${ask.italic ? "italic " : ""}${ask.weight ?? "400"} 24px "${fam}"`;
  const settle = async (): Promise<void> => {
    if (ask.fileHref) {
      const name = await fileFace(ask.fileHref, ask.weight ?? null);
      if (name) {
        el.style.fontFamily = `"${name}", "${fam}", var(--font-sans)`;
        return;
      }
    }
    const href = ask.google ? googleHref(ask.google) : null;
    if (href && (await googleSheet(href))) {
      const faces = await document.fonts.load(style, el.textContent || "Aa").catch(() => []);
      if (faces.length) return;
    }
    if (drawsIn(fam)) return;
    say(`Shown in a stand-in font: ${fam} ${href || ask.fileHref ? "didn't load here" : "isn't installed here"}.`);
  };
  void settle();
}

/** The line under a preview that says a font is a stand-in; hidden while it isn't. */
export const standInNote = (): HTMLElement => {
  const n = h("span", "lp-cap lp-standin");
  n.hidden = true;
  return n;
};
