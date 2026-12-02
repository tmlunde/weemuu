// A Weemuu's face (review 2, profile: the face editor): its colour, one of the Weemuu colours,
// and its ears, set by the owner on the Weemuu's page and kept on lean.agent (lean/team.ts).
// Without one the Weemuu has its cast's face (packages/ui/src/face.ts).

/** The Weemuu colours a face may take: packages/ui/src/tokens.ts `weemuu`, in that order (a test checks they match). */
export const FACE_COLOURS = ["#2E4FA3", "#8E3A86", "#3B6E80", "#6A4CB0", "#5D6478", "#7E5C3A", "#A0522D", "#4F6B2E"] as const;
export const EARS = ["tuft", "long", "nub", "flop"] as const;
export type Look = { colour: (typeof FACE_COLOURS)[number]; ears: (typeof EARS)[number] };

export class LookError extends Error {
  readonly code: "invalid_face" | "invalid_agent";
  constructor(code: LookError["code"], message: string) {
    super(message);
    this.name = "LookError";
    this.code = code;
  }
}


/** { colour, ears } from the lists above, or null for the cast's face again. */
export function checkLook(v: unknown): Look | null {
  if (v === null) return null;
  const bad = () => new LookError("invalid_face", `A face is { colour, ears }: colour one of ${FACE_COLOURS.join(", ")}; ears one of ${EARS.join(", ")}`);
  if (!v || typeof v !== "object") throw bad();
  const { colour, ears } = v as Record<string, unknown>;
  const c = typeof colour === "string" ? FACE_COLOURS.find((x) => x === colour.toUpperCase()) : undefined;
  const e = typeof ears === "string" ? EARS.find((x) => x === ears) : undefined;
  if (!c || !e) throw bad();
  return { colour: c, ears: e };
}
