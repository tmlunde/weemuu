import { describe, expect, it } from "vitest";
import { fillEnv, parseEnv, setEnvValue } from "./env.ts";

const example = `# comment
CREW_PORT=3200
SESSION_SECRET=
SIGNING_SECRET=
`;

let n = 0;
const random = () => `rnd${++n}`;

describe("parseEnv", () => {
  it("reads KEY=value lines and skips comments and blanks", () => {
    expect(parseEnv("# x\n\nA=1\nB = two words \nC=\n")).toEqual({ A: "1", B: "two words", C: "" });
  });
});

describe("fillEnv", () => {
  it("fills empty secrets with random values and keeps defaults", () => {
    n = 0;
    const out = parseEnv(fillEnv(example, "", random));
    expect(out).toEqual({ CREW_PORT: "3200", SESSION_SECRET: "rnd1", SIGNING_SECRET: "rnd2" });
  });

  it("never replaces a value the owner already set", () => {
    const existing = "CREW_PORT=4000\nSESSION_SECRET=keep-me\nEXTRA=1\n";
    const out = parseEnv(fillEnv(example, existing, random));
    expect(out.CREW_PORT).toBe("4000");
    expect(out.SESSION_SECRET).toBe("keep-me");
    expect(out.EXTRA).toBe("1");
    expect(out.SIGNING_SECRET).toMatch(/^rnd/);
  });

  it("fills a secret that is present but empty in .env", () => {
    const out = parseEnv(fillEnv(example, "SESSION_SECRET=\nSIGNING_SECRET=  \n", random));
    expect(out.SESSION_SECRET).toMatch(/^rnd/);
    expect(out.SIGNING_SECRET).toMatch(/^rnd/);
  });

  it("keeps a non-secret the owner left empty", () => {
    const ex = "CREW_TEST_DATABASE_URL=\nCREW_PORT=3200\n";
    expect(parseEnv(fillEnv(ex, "CREW_PORT=\n", random)).CREW_PORT).toBe("");
  });

  it("is stable when run twice", () => {
    const once = fillEnv(example, "", random);
    expect(fillEnv(example, once, random)).toBe(once);
  });
});

describe("setEnvValue", () => {
  it("replaces an existing line and keeps the rest", () => {
    expect(setEnvValue("# A=old\nA=old\nB=2\n", "A", "new")).toBe("# A=old\nA=new\nB=2\n");
  });

  it("appends a missing key", () => {
    expect(setEnvValue("B=2\n", "A", "x")).toBe("B=2\nA=x\n");
    expect(setEnvValue("", "A", "x")).toBe("A=x\n");
  });

  it("refuses values with line breaks", () => {
    expect(() => setEnvValue("", "A", "x\nB=evil")).toThrow(/line break/);
  });
});
