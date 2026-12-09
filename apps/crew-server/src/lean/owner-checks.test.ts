// What Weemuu checks on a For you card's Done (owner-checks.ts): the repo its GitHub App sees, the
// site that answers; said in words with what to do when it isn't so.
import { describe, expect, it } from "vitest";
import type { ItemView } from "./items.ts";
import { checkOf, createOwnerChecks } from "./owner-checks.ts";

const card = (check: unknown) => ({ kind: "for_you", payload: { check } }) as unknown as ItemView;

describe("a For you card's check", () => {
  it("reads only the two kinds, https only", () => {
    expect(checkOf({ check: { kind: "repo_ready", repo: "example-org/earnestio-web" } })).toEqual({ kind: "repo_ready", repo: "example-org/earnestio-web" });
    expect(checkOf({ check: { kind: "site_up", url: "http://app.earnest.io/" } })).toBeNull();
    expect(checkOf({ check: { kind: "run", cmd: "rm -rf /" } })).toBeNull();
    expect(checkOf({})).toBeNull();
  });

  it("repo_ready: the app sees it, case aside; else what to do; GitHub not answering is said so", async () => {
    const seen = createOwnerChecks({ appRepos: async () => ["example-org/EarnestIO-Web", "example-org/lumen-api"] });
    expect(await seen.check(card({ kind: "repo_ready", repo: "example-org/earnestio-web" }))).toEqual({ ok: true });
    const missing = await createOwnerChecks({ appRepos: async () => ["example-org/lumen-api"] }).check(card({ kind: "repo_ready", repo: "example-org/earnestio-web" }));
    expect(missing).toEqual({ ok: false, why: expect.stringMatching(/^Weemuu's GitHub App doesn't see example-org\/earnestio-web yet\. .*Repository access\. Then press Done again\.$/) });
    const down = await createOwnerChecks({ appRepos: async () => Promise.reject(new Error("502")) }).check(card({ kind: "repo_ready", repo: "example-org/earnestio-web" }));
    expect(down).toEqual({ ok: false, why: "Weemuu couldn't ask GitHub just now. Try Done again in a minute." });
  });

  it("repo_ready: an empty repo isn't ready, and says to add a README", async () => {
    const empty = createOwnerChecks({ appRepos: async () => ["example-org/earnestio-app"], hasBranch: async () => false });
    const r = await empty.check(card({ kind: "repo_ready", repo: "example-org/earnestio-app" }));
    expect(r).toEqual({ ok: false, why: 'example-org/earnestio-app is empty, so the team has nothing to start from. On GitHub, open it and press "Add a README" (or make it again with "Add a README file" ticked). Then press Done again.' });
    expect(await createOwnerChecks({ appRepos: async () => ["example-org/earnestio-app"], hasBranch: async () => true }).check(card({ kind: "repo_ready", repo: "example-org/earnestio-app" }))).toEqual({ ok: true });
    expect((await createOwnerChecks({ appRepos: async () => ["example-org/earnestio-app"], hasBranch: async () => null }).check(card({ kind: "repo_ready", repo: "example-org/earnestio-app" }))).ok).toBe(false);
  });

  it("site_up: 2xx or 3xx is up; another status or no answer is not yet; no check is the owner's word", async () => {
    const at = (status: number | null) => createOwnerChecks({ appRepos: async () => [], fetch: (async () => (status === null ? Promise.reject(new Error("ENOTFOUND")) : new Response(null, { status }))) as typeof fetch });
    const site = card({ kind: "site_up", url: "https://app.earnest.io/" });
    expect(await at(200).check(site)).toEqual({ ok: true });
    expect(await at(301).check(site)).toEqual({ ok: true });
    expect(await at(404).check(site)).toEqual({ ok: false, why: "https://app.earnest.io/ answers 404, not the site yet. Press Done again once it opens." });
    expect((await at(null).check(site)).ok).toBe(false);
    expect(await at(null).check(card(null))).toEqual({ ok: true });
  });
});
