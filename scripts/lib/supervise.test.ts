// The restart supervisor: a child that exits with 75 is started again; any other code ends
// it with that code; a restart loop stops.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { supervise } from "./supervise.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "crew-serve-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** A child that appends a line per start and exits with the next code in `codes`. */
function child(codes: number[]): string[] {
  const script = join(dir, "child.mjs");
  writeFileSync(
    script,
    `import { appendFileSync, readFileSync, existsSync } from "node:fs";
const log = ${JSON.stringify(join(dir, "starts"))};
const n = existsSync(log) ? readFileSync(log, "utf8").split("\\n").filter(Boolean).length : 0;
appendFileSync(log, (process.env.CREW_SUPERVISED ?? "-") + "\\n");
process.exit(${JSON.stringify(codes)}[n] ?? 0);`,
  );
  return [script];
}
const starts = () => readFileSync(join(dir, "starts"), "utf8").split("\n").filter(Boolean);

describe("serve (restart supervisor)", () => {
  it("starts the child again after exit code 75, and passes the final code up", async () => {
    const code = await supervise({ cmd: process.execPath, args: child([75, 75, 3]), env: { ...process.env, CREW_SUPERVISED: "1" }, log: () => undefined });
    expect(code).toBe(3);
    expect(starts()).toEqual(["1", "1", "1"]);
  });

  it("ends with 0 when the child ends with 0, without a restart", async () => {
    expect(await supervise({ cmd: process.execPath, args: child([0]), log: () => undefined })).toBe(0);
    expect(starts()).toHaveLength(1);
  });

  it("stops a restart loop", async () => {
    const lines: string[] = [];
    expect(await supervise({ cmd: process.execPath, args: child(Array(20).fill(75)), maxRestarts: 3, log: (l) => lines.push(l) })).toBe(1);
    expect(starts()).toHaveLength(4);
    expect(lines.at(-1)).toMatch(/4 restarts/);
  });

  it("gives up with 1 when the command can't start", async () => {
    expect(await supervise({ cmd: join(dir, "no-such-binary"), args: [], log: () => undefined })).toBe(1);
  });
});
