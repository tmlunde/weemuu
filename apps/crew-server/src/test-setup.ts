// Tests never reach the internet: fetch answers only this machine (the test servers and a
// local Paperclip). A call to GitHub, Google or anyone else fails loudly instead of being
// made, so a missing stub can't send a test key out.
const LOCAL = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const realFetch = globalThis.fetch;

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (!LOCAL.has(url.hostname)) throw new Error(`tests may not reach ${url.hostname}: stub this call`);
  return realFetch(input, init);
}) as typeof fetch;
