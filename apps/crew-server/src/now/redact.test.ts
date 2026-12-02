import { describe, expect, it } from "vitest";
import { HIDDEN, redact, secretValues } from "./redact.ts";

// Fake secrets for the tests, put together at runtime so no secret-shaped string sits in the
// repo (gitleaks scans it). None of these is real.
const join = (...parts: string[]) => parts.join("");
const JWT = [join("eyJhbGciOiJIUzI1", "NiJ9"), join("eyJzdWIiOiJhZ2Vu", "dCJ9"), join("c2lnbmF0dXJl", "LXRoaW5n")].join(".");
const GHP = join("gh", "p_", "0123456789abcdef", "ghijABCDEFGHIJ");
const GHO = join("gh", "o_", "0123456789abcdef", "ghijABCDEFGHIJ");
const GHPAT = join("github", "_pat_", "11ABCDEFG0123456789_", "abcdefghijklmnopqrstuvwxyz");
const SK = join("s", "k-", "ant-", "api03-", "0123456789", "abcdef", "ABCDEF");
const PCP = join("pc", "p_", "39013df240ec3f0c30", "7589dbdc373635f5b10bd34b578d43");
const AKIA = join("AK", "IA", "IOSFODNN7", "EXAMPLE");
const PEM = join("-----BEGIN OPENSSH ", "PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n-----END OPENSSH ", "PRIVATE KEY-----");
const BOARD = join("board-", "token-", "123456789");
const AUTH = join("abcdef", "0123456789");

describe("hiding secrets in what a run shows", () => {
  it("hides Crew's own secret settings by value", () => {
    const known = secretValues({ PAPERCLIP_BOARD_TOKEN: BOARD, CREW_PORT: "3200", BETTER_AUTH_SECRET: AUTH, SHORT_TOKEN: "x" });
    expect(known).toEqual([BOARD, AUTH]);
    expect(redact(`token is ${BOARD} here`, known)).toBe(`token is ${HIDDEN} here`);
  });

  it("hides an `env` dump's secret lines and an echoed key", () => {
    const env = ["PATH=/usr/bin", "WEEMUU_RUN_TOKEN=" + JWT, "GITHUB_TOKEN=" + GHP, "HOME=/home/ann"].join("\n");
    const out = redact(env);
    expect(out).toContain("PATH=/usr/bin");
    expect(out).toContain("HOME=/home/ann");
    expect(out).toContain(`WEEMUU_RUN_TOKEN=${HIDDEN}`);
    // The old name, in a log from before the rename, is hidden too.
    expect(redact("PAPERCLIP_API_KEY=" + JWT)).toBe(`PAPERCLIP_API_KEY=${HIDDEN}`);
    expect(out).toContain(`GITHUB_TOKEN=${HIDDEN}`);
    expect(out).not.toMatch(/eyJ|ghp_/);
    expect(redact(`$ echo $WEEMUU_RUN_TOKEN\n${JWT}`)).toBe(`$ echo $WEEMUU_RUN_TOKEN\n${HIDDEN}`);
  });

  it("hides keys and tokens by their shape", () => {
    for (const secret of [
      SK,
      GHO,
      GHPAT,
      PCP,
      AKIA,
      PEM,
    ]) {
      expect(redact(`x ${secret} y`), secret).toBe(`x ${HIDDEN} y`);
    }
    expect(redact(`Authorization: ${join("Bear", "er abc.def-ghi_jkl0123")}`)).toBe(`Authorization: Bearer ${HIDDEN}`);
  });

  it("leaves ordinary output alone", () => {
    const text = "Ran tests: 3 passed\nCommitted 4f60006 Add hello.sh\nTOKENS_USED=12";
    expect(redact(text)).toBe(text.replace("TOKENS_USED=12", `TOKENS_USED=${HIDDEN}`));
    expect(redact("hello from the sandbox")).toBe("hello from the sandbox");
  });
});
