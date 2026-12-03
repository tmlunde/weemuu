// A picture the owner pastes on a design card (Made of, lean/made-of.ts): png, jpeg, webp and
// gif only, checked by its first bytes. No SVG, which can carry script.

export const PICTURE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

export const PASTED_MAX_BYTES = 60 * 1024;

/** Whether the bytes are a picture of the type they claim, by their first bytes. */
export function pastedType(type: string, b: Buffer): boolean {
  const at = (i: number, ...xs: number[]) => xs.every((x, k) => b[i + k] === x);
  switch (type) {
    case "image/png":
      return at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case "image/jpeg":
      return at(0, 0xff, 0xd8, 0xff);
    case "image/gif":
      return at(0, 0x47, 0x49, 0x46, 0x38);
    case "image/webp":
      return at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50);
    default:
      return false;
  }
}

// A file read from the repo for the design library (spaces/design-read.ts): a logo, an icon or a
// share image, or the font file a type item is drawn in. Bigger than a pasted picture: a share
// image is a photo. Never SVG; a font only by its first bytes.
export const FONT_TYPES: Record<string, string> = { woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf" };
export const READ_TYPES: Record<string, string> = { ...PICTURE_TYPES, ...FONT_TYPES };
export const READ_MAX_BYTES = 4 * 1024 * 1024;

/** Whether the bytes are a picture or a font of the type they claim, by their first bytes. */
export function readType(type: string, b: Buffer): boolean {
  const at = (i: number, ...xs: number[]) => xs.every((x, k) => b[i + k] === x);
  switch (type) {
    case "font/woff2":
      return b.subarray(0, 4).toString("latin1") === "wOF2";
    case "font/woff":
      return b.subarray(0, 4).toString("latin1") === "wOFF";
    case "font/ttf":
      return at(0, 0x00, 0x01, 0x00, 0x00) || b.subarray(0, 4).toString("latin1") === "true";
    case "font/otf":
      return b.subarray(0, 4).toString("latin1") === "OTTO";
    default:
      return pastedType(type, b);
  }
}
