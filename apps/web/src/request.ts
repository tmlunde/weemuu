// The one way a page asks crew-server for JSON. It never throws: no answer is status 0, a body that isn't JSON is null.
// The session cookie goes with it (same origin). A JSON body is sent as JSON.

export interface Answer {
  status: number;
  body: unknown;
}

export async function request(path: string, o: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown } = {}): Promise<Answer> {
  const init: RequestInit = { method: o.method ?? "GET", headers: { accept: "application/json" } };
  if (o.body !== undefined) {
    init.headers = { accept: "application/json", "content-type": "application/json" };
    init.body = JSON.stringify(o.body);
  }
  const res = await fetch(path, init).catch(() => null);
  if (!res) return { status: 0, body: null };
  if (res.status === 204) return { status: 204, body: null };
  return { status: res.status, body: await res.json().catch(() => null) };
}
