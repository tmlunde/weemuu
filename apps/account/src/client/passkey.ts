// weemuu.com's one script (part 8b): "Use a passkey" and "Add a passkey" through WebAuthn, and the
// hand-off form that posts itself to the team's install. The server makes the options and checks
// the answers (src/passkeys.ts); this only moves bytes between them and the browser.
// Served with its types stripped (assets.ts), so it is plain TypeScript without imports.

type Json = Record<string, unknown>;

const toBytes = (s: string): ArrayBuffer => {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "="));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out.buffer;
};
const toText = (buf: ArrayBuffer | null): string | null => {
  if (!buf) return null;
  let s = "";
  for (const x of new Uint8Array(buf)) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function post(path: string, body: unknown): Promise<Json> {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}), credentials: "same-origin" });
  const j = (await r.json().catch(() => ({}))) as Json;
  if (!r.ok) throw Object.assign(new Error(String(j.message ?? "That didn't work. Try again.")), { next: j.next });
  return j;
}

async function signIn(): Promise<string> {
  const o = (await post("/auth/passkey/options", {})) as Json & { challenge: string; allowCredentials?: { id: string }[] };
  const cred = (await navigator.credentials.get({
    publicKey: {
      challenge: toBytes(o.challenge),
      rpId: o.rpId as string,
      timeout: o.timeout as number,
      userVerification: o.userVerification as UserVerificationRequirement,
      allowCredentials: (o.allowCredentials ?? []).map((c) => ({ type: "public-key" as const, id: toBytes(c.id) })),
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("No passkey was used.");
  const a = cred.response as AuthenticatorAssertionResponse;
  const done = await post("/auth/passkey/verify", {
    id: cred.id,
    rawId: toText(cred.rawId),
    type: cred.type,
    clientExtensionResults: cred.getClientExtensionResults(),
    response: { clientDataJSON: toText(a.clientDataJSON), authenticatorData: toText(a.authenticatorData), signature: toText(a.signature), userHandle: toText(a.userHandle) },
  });
  return String(done.next);
}

async function add(): Promise<string> {
  const o = (await post("/auth/passkey/add/options", {})) as Json & {
    challenge: string;
    rp: PublicKeyCredentialRpEntity;
    user: { id: string; name: string; displayName: string };
    pubKeyCredParams: PublicKeyCredentialParameters[];
    excludeCredentials?: { id: string }[];
    authenticatorSelection?: AuthenticatorSelectionCriteria;
  };
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: toBytes(o.challenge),
      rp: o.rp,
      user: { id: toBytes(o.user.id), name: o.user.name, displayName: o.user.displayName },
      pubKeyCredParams: o.pubKeyCredParams,
      timeout: o.timeout as number,
      attestation: "none",
      excludeCredentials: (o.excludeCredentials ?? []).map((c) => ({ type: "public-key" as const, id: toBytes(c.id) })),
      ...(o.authenticatorSelection ? { authenticatorSelection: o.authenticatorSelection } : {}),
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("No passkey was made.");
  const r = cred.response as AuthenticatorAttestationResponse;
  const done = await post("/auth/passkey/add", {
    id: cred.id,
    rawId: toText(cred.rawId),
    type: cred.type,
    clientExtensionResults: cred.getClientExtensionResults(),
    response: { clientDataJSON: toText(r.clientDataJSON), attestationObject: toText(r.attestationObject), transports: r.getTransports?.() ?? [] },
  });
  return String(done.next);
}

for (const b of document.querySelectorAll<HTMLButtonElement>("[data-passkey]")) {
  b.addEventListener("click", async () => {
    const err = b.parentElement?.parentElement?.querySelector<HTMLElement>("[data-passkey-error]") ?? document.querySelector<HTMLElement>("[data-passkey-error]");
    b.disabled = true;
    if (err) err.hidden = true;
    try {
      location.assign(b.dataset.passkey === "add" ? await add() : await signIn());
    } catch (e) {
      const next = (e as { next?: unknown }).next;
      if (typeof next === "string" && next.startsWith("/")) return location.assign(next);
      if (err) {
        err.textContent = e instanceof DOMException ? "The passkey didn't answer. Try again." : (e as Error).message;
        err.hidden = false;
      }
      b.disabled = false;
    }
  });
}

// The hand-off: post the signed token to the team's own address at once.
document.querySelector<HTMLFormElement>("form[data-autosubmit]")?.submit();
