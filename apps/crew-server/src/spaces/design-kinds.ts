// The design library's words, shared by core.ts and the pure repo reader (design-read.ts), so
// the reader imports nothing of the old server (the lean server reuses it: lean/made-of.ts).
/** The design library's sections (spec D1), in the order the library shows them. Screens are a project's only. */
export const SECTIONS = ["rules", "logo", "creatures", "sound", "colour", "type", "space", "icons", "voice", "components", "screens"] as const;
export type Section = (typeof SECTIONS)[number];
/**
 * How a library item is drawn (migration 085): a kind and a few safe parameters, never markup.
 * The page draws each kind itself; an item without a preview falls back to its facts.
 */
export const PREVIEW_KINDS = ["swatch", "ramp", "logo", "logo-reversed", "mark", "favicon", "type", "icon", "voice", "screen", "button", "input", "card", "chip", "states", "creature", "picture", "scale", "radius", "target", "focus", "spec", "sound"] as const;
export type PreviewKind = (typeof PREVIEW_KINDS)[number];
export type Preview = { kind: PreviewKind } & Record<string, string | number | boolean | string[]>;
export type Fact = { label: string; value: string };
