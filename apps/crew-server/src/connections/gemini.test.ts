// Gemini's Test with a stubbed fetch: nothing here calls Google. The key goes only in the
// x-goog-api-key header, and only image models come back, one of them recommended.
import { describe, expect, it } from "vitest";
import { Secret } from "../secret.ts";
import { createGemini, GeminiError, imageModels } from "./gemini.ts";
import type { Fetch } from "./github.ts";

const KEY = "key-test-not-real";
const MODELS = [
  { name: "models/gemini-2.5-flash", displayName: "Gemini 2.5 Flash", supportedGenerationMethods: ["generateContent", "countTokens"] },
  { name: "models/gemini-2.5-flash-image-preview", displayName: "Nano Banana preview", supportedGenerationMethods: ["generateContent"] },
  { name: "models/gemini-2.5-flash-image", displayName: "Nano Banana", supportedGenerationMethods: ["generateContent"] },
  { name: "models/imagen-4.0-generate-001", displayName: "Imagen 4", supportedGenerationMethods: ["predict"] },
  { name: "models/text-embedding-004", displayName: "Embedding", supportedGenerationMethods: ["embedContent"] },
  { name: "models/gemini-x-image", displayName: "bad\u0007name", supportedGenerationMethods: ["generateContent"] },
  { name: "tunedModels/mine-image", supportedGenerationMethods: ["generateContent"] },
];

describe("image models", () => {
  it("keeps the models that make images and recommends a stable flash image model", () => {
    expect(imageModels(MODELS)).toEqual([
      { id: "gemini-2.5-flash-image-preview", displayName: "Nano Banana preview", recommended: false },
      { id: "gemini-2.5-flash-image", displayName: "Nano Banana", recommended: true },
      { id: "imagen-4.0-generate-001", displayName: "Imagen 4", recommended: false },
      { id: "gemini-x-image", displayName: "gemini-x-image", recommended: false },
    ]);
  });

  it("recommends a stable Imagen, else the first, and exactly one", () => {
    expect(imageModels([MODELS[1], MODELS[3]]).filter((m) => m.recommended).map((m) => m.id)).toEqual(["imagen-4.0-generate-001"]);
    expect(imageModels([MODELS[1]]).filter((m) => m.recommended).map((m) => m.id)).toEqual(["gemini-2.5-flash-image-preview"]);
    expect(imageModels([])).toEqual([]);
  });
});

describe("the models call", () => {
  it("sends the key only in the header, and follows pages", async () => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const f: Fetch = async (url, init) => {
      calls.push({ url, headers: init.headers });
      const first = !url.includes("pageToken");
      return { status: 200, json: async () => (first ? { models: MODELS.slice(0, 3), nextPageToken: "p2" } : { models: MODELS.slice(3) }) };
    };
    const models = await createGemini({ fetch: f }).listImageModels(new Secret(KEY));
    expect(models.map((m) => m.id)).toContain("imagen-4.0-generate-001");
    expect(calls.map((c) => c.url)).toEqual(["https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&pageToken=p2"]);
    for (const c of calls) {
      expect(c.url).not.toContain(KEY);
      expect(c.headers["x-goog-api-key"]).toBe(KEY);
      expect(Object.keys(c.headers)).not.toContain("authorization");
    }
  });

  it("says what went wrong as a code, never with Google's text or the key", async () => {
    for (const [status, want] of [[400, "invalid_key"], [403, "rejected"], [429, "rejected"], [500, "unreachable"]] as const) {
      const f: Fetch = async () => ({ status, json: async () => ({ error: { message: `API key not valid: ${KEY}` } }) });
      const e = (await createGemini({ fetch: f }).listImageModels(new Secret(KEY)).catch((x: unknown) => x)) as GeminiError;
      expect(e.code).toBe(want);
      expect(e.message).not.toContain(KEY);
    }
    const down: Fetch = async () => {
      throw new Error(`getaddrinfo ${KEY}`);
    };
    const e = (await createGemini({ fetch: down }).listImageModels(new Secret(KEY)).catch((x: unknown) => x)) as GeminiError;
    expect(e.code).toBe("unreachable");
    expect(e.message).not.toContain(KEY);
  });
});
