// Gemini for Connections: the owner pastes an API key, Test lists the models this key can use
// to make images, and the owner picks one. The key goes to Google in the x-goog-api-key
// header only: never in a URL, an error, a log line or a chat. Weemuu makes Gemini calls
// itself; no agent gets the key.
import type { Secret } from "../secret.ts";
import type { Fetch } from "./github.ts";

const MODELS_URL = "https://generativelanguage.googleapis.com/v1beta/models";
export const GEMINI_DOMAIN = "generativelanguage.googleapis.com";

export type GeminiErrorCode = "invalid_key" | "rejected" | "unreachable";

export class GeminiError extends Error {
  readonly code: GeminiErrorCode;
  constructor(code: GeminiErrorCode) {
    super(code);
    this.name = "GeminiError";
    this.code = code;
  }
}

export const GEMINI_REASONS: Record<GeminiErrorCode, string> = {
  invalid_key: "Google says this key isn't valid. Check it and paste it again.",
  rejected: "Google refused the call (the API isn't on for this key's project, or a quota).",
  unreachable: "Google didn't answer. Try again in a minute.",
};

export interface ImageModel {
  id: string;
  displayName: string;
  recommended: boolean;
}

const MODEL_ID = /^[a-z0-9][a-z0-9.-]{0,99}$/;

/**
 * The models that make images: Gemini's image models (generateContent, "image" in the name)
 * and Imagen (predict). Exactly one is recommended: a stable Gemini flash image model if
 * there is one, else a stable Imagen, else the first.
 */
export function imageModels(raw: unknown[]): ImageModel[] {
  const out: Omit<ImageModel, "recommended">[] = [];
  for (const m of raw) {
    const o = m as { name?: unknown; displayName?: unknown; supportedGenerationMethods?: unknown } | null;
    if (!o || typeof o.name !== "string" || !o.name.startsWith("models/")) continue;
    const id = o.name.slice("models/".length);
    if (!MODEL_ID.test(id)) continue;
    const methods = Array.isArray(o.supportedGenerationMethods) ? o.supportedGenerationMethods : [];
    const gemini = id.startsWith("gemini-") && id.includes("image") && methods.includes("generateContent");
    const imagen = id.startsWith("imagen-") && methods.includes("predict");
    if (!gemini && !imagen) continue;
    const displayName = typeof o.displayName === "string" && o.displayName.length <= 100 && !/\p{Cc}/u.test(o.displayName) ? o.displayName : id;
    if (!out.some((x) => x.id === id)) out.push({ id, displayName });
  }
  const stable = (id: string) => !/preview|exp/.test(id);
  const pick = out.find((m) => /^gemini-.*flash.*image/.test(m.id) && stable(m.id)) ?? out.find((m) => m.id.startsWith("imagen-") && stable(m.id)) ?? out[0];
  return out.map((m) => ({ ...m, recommended: m === pick }));
}

export function createGemini(o: { fetch?: Fetch; timeoutMs?: number } = {}) {
  const doFetch: Fetch = o.fetch ?? ((url, init) => fetch(url, init));
  const timeoutMs = o.timeoutMs ?? 15_000;
  return {
    /** Test: the models list with this key (a real call), filtered to image models. */
    async listImageModels(key: Secret): Promise<ImageModel[]> {
      const all: unknown[] = [];
      let pageToken: string | null = null;
      for (let page = 0; page < 5; page++) {
        const url = `${MODELS_URL}?pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
        let res: Awaited<ReturnType<Fetch>>;
        try {
          res = await doFetch(url, { headers: { "x-goog-api-key": key.reveal(), accept: "application/json", "user-agent": "weemuu" }, signal: AbortSignal.timeout(timeoutMs) });
        } catch {
          throw new GeminiError("unreachable");
        }
        const body = (await res.json().catch(() => null)) as { models?: unknown; nextPageToken?: unknown; error?: { status?: unknown; details?: unknown } } | null;
        if (res.status === 400 || res.status === 401) {
          // Google answers a bad key with 400 INVALID_ARGUMENT / API_KEY_INVALID.
          throw new GeminiError("invalid_key");
        }
        if (res.status === 403 || res.status === 429) throw new GeminiError("rejected");
        if (res.status !== 200 || !body) throw new GeminiError("unreachable");
        if (Array.isArray(body.models)) all.push(...body.models);
        pageToken = typeof body.nextPageToken === "string" && body.nextPageToken.length <= 500 ? body.nextPageToken : null;
        if (!pageToken) break;
      }
      return imageModels(all);
    },
  };
}

export type Gemini = ReturnType<typeof createGemini>;
