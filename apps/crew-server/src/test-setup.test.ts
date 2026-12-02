// The guard in test-setup.ts: nothing leaves this machine from a test.
import { expect, it } from "vitest";

it("refuses fetches to the internet before they are made", async () => {
  await expect(fetch("https://generativelanguage.googleapis.com/v1beta/models")).rejects.toThrow("tests may not reach generativelanguage.googleapis.com");
  await expect(fetch(new URL("https://api.github.com/user"))).rejects.toThrow("stub this call");
});
