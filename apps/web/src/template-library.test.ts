// Weemuu's template library is repo data: its colours must be the tokens, its rules the 8 page
// rules, its paths real files, and its brief for a keeper must carry all of it.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { VOICE_RANGE as SHARED_RANGE } from "@workforce/shared/spoken";
import { cast, contrastRatio, FEELINGS, VOICE_RANGE, dark, FACE_STATES, GESTURES, isLineIcon, LOCKUP, motion, palette, radius, size, SOUND_CAST, SOUND_IDENTITIES, space, WAYS } from "@workforce/ui";
import { TEMPLATE_CAST, TEMPLATE_FEELINGS, TEMPLATE_GESTURES, TEMPLATE_ICONS, TEMPLATE_LIBRARY as T, TEMPLATE_SOUND, TEMPLATE_STATES, TEMPLATE_WAYS, templateBrief, templateItems } from "@workforce/shared/template-library";
import { clipOf } from "./library-sound.ts";

const root = join(import.meta.dirname, "../../..");

describe("Weemuu's template library", () => {
  it("uses the design tokens' colours, so the two never drift", () => {
    const tokens = new Set<string>(Object.values(palette));
    for (const c of T.colours) expect(tokens.has(c.hex), c.name).toBe(true);
    expect(T.colours.find((c) => c.name === "Your turn")?.hex).toBe(palette.yourTurn);
    // Every text colour reads on white.
    for (const name of ["Spruce", "Slate", "Lichen", "OK", "Danger"]) expect(contrastRatio(T.colours.find((c) => c.name === name)!.hex, "#FFFFFF"), name).toBeGreaterThanOrEqual(4.5);
  });

  it("has the 8 page rules, the app's type sizes and every face state", () => {
    expect(T.principles).toHaveLength(8);
    expect(T.type.sizes.map((s) => s.px)).toEqual([28, 17, 15, 14, 13]);
    // The sizes are the tokens' own.
    expect(T.type.sizes.map((s) => s.px)).toEqual([size.head, size.itemTitle, size.body, size.ui, size.meta]);
    expect(T.motion.map((m) => m.state)).toEqual(["idle", "think", "read", "write", "happy", "needs", "asleep"]);
  });

  it("names files that are in the repo", () => {
    for (const p of [...T.components.map((c) => c.path), ...T.assets.map((a) => a.path)]) expect(existsSync(join(root, p)), p).toBe(true);
  });

  it("briefs a keeper with the colours, type, voice and rules", () => {
    const b = templateBrief();
    expect(b).toContain("Spruce #151A16");
    expect(b).toContain("Atkinson Hyperlegible Next");
    expect(b).toContain("8. Leave out anything");
  });

  it("as library items: unique slots, the cast and states of @workforce/ui, real icons and real files", () => {
    const items = templateItems();
    expect(new Set(items.map((i) => i.slot)).size).toBe(items.length);
    for (const i of items) expect(i.slot, i.title).toMatch(/^[a-z][a-z0-9-]{0,39}$/);
    const row = (c: { id: string; name: string; role: string; colour: string }) => [c.id, c.name, c.role, c.colour].join();
    expect(TEMPLATE_CAST.map(row).sort()).toEqual(cast.map(row).sort());
    expect([...TEMPLATE_STATES].sort()).toEqual([...FACE_STATES].sort());
    for (const [name] of TEMPLATE_ICONS) expect(isLineIcon(name), name).toBe(true);
    for (const i of items) {
      for (const f of i.facts) {
        if (f.label === "Lives in") expect(existsSync(join(root, f.value.replace(/^weemuu:/, ""))), f.value).toBe(true);
        if (f.label === "File") expect(existsSync(join(root, f.value)), f.value).toBe(true);
      }
    }
    expect(items.filter((i) => i.section === "colour" && i.slot !== "colour-dark-theme").map((i) => i.preview.hex)).toEqual(T.colours.map((c) => c.hex));
    expect(items.filter((i) => i.preview.kind === "creature").length).toBeGreaterThan(10);
  });

  it("the Sound section is the approved design's: its nine moods, a Play for each Weemuu, no one else's names", () => {
    expect(TEMPLATE_FEELINGS.map((f) => f.id)).toEqual([...FEELINGS]);
    const sound = templateItems().filter((i) => i.section === "sound");
    expect(sound.filter((i) => i.slot.startsWith("sound-mood-")).map((i) => i.preview.mood)).toEqual([...FEELINGS]);
    for (const i of sound) expect(JSON.stringify(i), i.slot).not.toMatch(/totaka|burtt/i);
    expect(sound.some((i) => i.preview.tryIt === true)).toBe(true);
  });

  it("keeps a picked voice in the same ranges on the server and in the UI kit", () => {
    expect(VOICE_RANGE).toEqual(SHARED_RANGE);
  });

  it("has the Sound section: each voice's identity as the UI kit's, the gestures and ways as its, and every sound plays", () => {
    expect(TEMPLATE_SOUND.map((v) => v.id)).toEqual([...SOUND_CAST]);
    for (const v of TEMPLATE_SOUND) expect({ words: v.words, voice: v.voice, own: v.own }, v.id).toEqual(SOUND_IDENTITIES[v.id]);
    expect([...TEMPLATE_GESTURES]).toEqual([...GESTURES]);
    expect([...TEMPLATE_WAYS]).toEqual([...WAYS]);
    const sound = templateItems().filter((i) => i.section === "sound");
    expect(sound.length).toBeGreaterThan(10);
    for (const i of sound.filter((x) => x.preview.kind === "sound")) expect(clipOf(i.preview), i.slot).not.toBeNull();
  });

  it("starts with the owner's rules: Never (no dark bars, brackets or stripes), Selected, Simple, Yellow", () => {
    const items = templateItems();
    const rules = items.filter((i) => i.section === "rules");
    expect(items[0]!.slot).toBe("rule-never");
    expect(rules.map((r) => r.title)).toEqual(["Never", "Selected and current", "Simple", "Yellow"]);
    const never = rules[0]!.note;
    for (const words of ["dark accent bar", "( or ]", "thick dark stripe on the left", "Selected grey"]) expect(never, words).toContain(words);
    expect(rules[1]!.note).toContain(palette.selected);
    expect(rules[1]!.note).toContain(palette.active);
    expect(rules[2]!.note).toContain("One hero per screen. At most one primary action.");
    expect(rules[3]!.note).toMatch(/only other yellow/);
    expect(T.colours.find((c) => c.name === "Selected")?.hex).toBe(palette.selected);
    expect(templateBrief()).toContain(`Rules: Never: ${T.rules[0]!.sentence}`);
  });

  it("has the logo's manual: lockups, the rule's numbers, sizes, colours, don'ts and where it comes from", () => {
    const items = templateItems();
    const logo = items.filter((i) => i.section === "logo");
    expect(logo.map((i) => i.slot)).toEqual(["logo-horizontal", "logo-wordmark", "logo-domain", "logo-stacked", "logo-word-alone", "logo-the-weemuu", "logo-proportion", "logo-clear-space", "logo-minimum", "logo-favicon", "logo-mark", "logo-home-screen-icon", "logo-colours", "logo-donts", "logo-origin"]);
    const by = new Map(logo.map((i) => [i.slot, i]));
    const fact = (slot: string, label: string) => by.get(slot)!.facts.find((f) => f.label === label)?.value;
    // The overview shows the first: the horizontal lockup, drawn from the wordmark and the mark.
    expect(logo[0]!.preview).toEqual({ kind: "lockup", lockup: "horizontal" });
    for (const [slot, file] of [["logo-horizontal", "lockup-horizontal.svg"], ["logo-stacked", "lockup-stacked.svg"], ["logo-wordmark", "wordmark.svg"], ["logo-domain", "wordmark-domain.svg"]]) expect(fact(slot!, "File")).toBe(`packages/ui/brand/${file}`);
    // The rule's numbers are brand.ts LOCKUP's.
    const rule = by.get("logo-proportion")!.note;
    for (const n of [LOCKUP.creature, LOCKUP.gap, LOCKUP.overshoot, LOCKUP.stackedCreature, LOCKUP.stackedGap]) expect(rule, String(n)).toContain(`${n} x`);
    expect(rule).toMatch(/visible creature, not its image's frame/);
    expect(by.get("logo-clear-space")!.note).toContain(`${LOCKUP.clear} x clear on every side`);
    expect(by.get("logo-minimum")!.note).toContain(`${LOCKUP.minWord} px tall, with a ${LOCKUP.minCreature} px creature; the word alone at least ${LOCKUP.minWordAlone} px`);
    expect(fact("logo-favicon", "Value")).toBe(LOCKUP.favicon.join(" · ") + " px");
    expect(by.get("logo-colours")!.note).toMatch(/Spruce ink on a pale ground, or white on Spruce/);
    expect(by.get("logo-colours")!.note).toMatch(/never sits on yellow.*Never the old lilac and plum, never a gradient/);
    for (const w of ["stretch", "outline", "shadow", "re-type it in another font", "ears", "box or a circle", "Always lowercase: weemuu"]) expect(by.get("logo-donts")!.note, w).toContain(w);
    expect(by.get("logo-origin")!.note).toMatch(/MuseoModerno.*SIL Open Font License 1\.1.*© Unheardheard AS/);
    // When to use each lockup is said, and the word is never typed in Atkinson any more.
    for (const slot of ["logo-horizontal", "logo-stacked", "logo-word-alone", "logo-the-weemuu"]) expect(by.get(slot)!.note.length, slot).toBeGreaterThan(60);
    expect(JSON.stringify(logo)).not.toMatch(/Atkinson/);
  });

  it("has the space and motion tokens as the code has them", () => {
    const byslot = new Map(templateItems().map((i) => [i.slot, i]));
    const value = (slot: string) => byslot.get(slot)!.facts.find((f) => f.label === "Value")!.value;
    const steps = [space[1], space[2], space[3], space[4], space[5], space[6], space[8], space[10], space[12]];
    expect(value("space-spacing")).toBe(steps.join(" · "));
    expect(value("space-corners")).toBe([radius.row, radius.card, radius.panel, radius.pill].join(" · "));
    expect(radius.control).toBe(radius.row);
    expect(value("space-touch")).toBe(`${space.touch} px`);
    const m = byslot.get("space-motion")!.note;
    for (const v of [`${motion.duration} ms`, `${motion.fold} ms`, `${motion.cause} ms`, `${motion.causeLarge} ms`, motion.ease, motion.settle]) expect(m, v).toContain(v);
    expect(byslot.get("space-reduced-motion")!.note).toMatch(/instant/);
    expect(value("space-focus")).toBe("2 px Spruce · 2 px offset");
    expect(byslot.get("colour-dark-theme")!.facts.find((f) => f.label === "Ground")!.value).toBe(dark.ground);
    expect(byslot.get("colour-dark-theme")!.facts.find((f) => f.label === "Surface")!.value).toBe(dark.surface);
    expect(byslot.get("colour-dark-theme")!.facts.find((f) => f.label === "Ink")!.value).toBe([dark.ink, dark.ink2, dark.ink3].join(" · "));
    // Every icon says when to use it; the gaps are named, and the voice rules have their own item.
    for (const i of templateItems().filter((x) => x.section === "icons")) expect(i.note, i.slot).not.toBe("");
    expect(byslot.get("icon-not-yet")!.note).toMatch(/Back.*OK.*Danger/);
    expect(byslot.get("voice-rules")!.title).toBe("Voice");
    expect(byslot.get("component-status-pill")!.facts.find((f) => f.label === "Gap")!.value).toMatch(/stuck, failed or done/);
  });
});
