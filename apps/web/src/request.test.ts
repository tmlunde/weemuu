import { afterEach, describe, expect, it, vi } from "vitest";
import { request } from "./request.ts";

afterEach(() => vi.unstubAllGlobals());

describe("request", () => {
  it("GETs JSON and gives the status and body", async () => {
    const fetch = vi.fn(async () => new Response('{"ok":1}', { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    expect(await request("/api/shell")).toEqual({ status: 200, body: { ok: 1 } });
    expect(fetch).toHaveBeenCalledWith("/api/shell", { method: "GET", headers: { accept: "application/json" } });
  });
  it("sends a body as JSON", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    expect(await request("/api/session", { method: "POST", body: { password: "x" } })).toEqual({ status: 204, body: null });
    expect(fetch).toHaveBeenCalledWith("/api/session", { method: "POST", headers: { accept: "application/json", "content-type": "application/json" }, body: '{"password":"x"}' });
  });
  it("never throws: no answer is 0, a body that isn't JSON is null", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    expect(await request("/api/home")).toEqual({ status: 0, body: null });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 502 })));
    expect(await request("/api/home")).toEqual({ status: 502, body: null });
  });
});
